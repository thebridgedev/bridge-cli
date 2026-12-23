import { InvalidArgumentError, type Command } from 'commander';
import { resolve } from 'node:path';
import { appOfKey, appOfKeyCode, KEY_CODE_INSTRUCTION, keys } from '../api/keys.js';
import { CliError } from '../core/errors.js';
import { call } from '../core/http.js';
import { ROUTES } from '../core/routes.js';
import { fillPath } from '../core/urls.js';
import { newSessionSecret, planSave, SESSION_SECRET_VAR, writeKey } from '../setup/key-save.js';
import { serverUsesOf, svelteKitMajor } from '../setup/sveltekit-env.js';
import { action, collect, type Deps } from './context.js';

/** What the app's server does with its key, and the privilege each needs: shown on `bridge key create --help`. */
export const SERVER_KEY_PRIVILEGES: readonly (readonly [string, string])[] = [
  ['billing.usage:write', 'count usage and hold plan limits (@RequireQuota, usage.hold, usage.count)'],
  ['flags.discoveries:write', 'report the flag keys the code reads that Bridge has no result for'],
  ['communication.emails:send', 'send the app\'s emails and messages from the server'],
  ['events.app:write', 'send the app\'s own events to its event log'],
  ['billing:read', 'read a workspace\'s plan and usage from a job with no person'],
];

const PRIVILEGE_HELP = `A privilege the key holds; repeat for several. Give the key one for each thing the server does: ${SERVER_KEY_PRIVILEGES.map(([privilege, what]) => `${privilege} to ${what}`).join('; ')}. A key without the one a call needs is refused. \`bridge key privileges\` lists every one`;

function days(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new InvalidArgumentError('A whole number of days from 1 to 365.');
  return n;
}

/**
 * An unknown option is refused naming the options there are, in the error line itself: commander's help after it goes to
 * another stream, and an assistant that reads only the error guessed again (`--dotenv` for `--file`).
 */
export function namesOptionsWhenUnknown(command: Command): Command {
  (command as unknown as { unknownOption: (flag: string) => void }).unknownOption = (flag: string): void => {
    const listed = command.options.filter((each) => !each.hidden).map((each) => each.flags);
    command.error(`error: unknown option '${flag}'. ${command.name()} takes: ${listed.join(', ')}.`, { code: 'commander.unknownOption' });
  };
  return command;
}

export function registerKeyCommands(program: Command, deps: Deps): void {
  const key = program.command('key').description('App keys: what the app\'s own server calls Bridge with. Counting usage and plan limits needs --privilege billing.usage:write; see `bridge guide billing`');

  key
    .command('list')
    .description('The app\'s keys (never their secrets)')
    .action(
      action(deps, async (ctx) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await keys.list(c, appId));
      }),
    );

  const create = key
    .command('create')
    .description('Make an app key and write it into the project\'s env file as BRIDGE_APP_KEY: .env.local for Next.js, .env otherwise, as `bridge key save` writes it (readable only by you, added to .gitignore if git would not ignore it, refused if git tracks it). The key is not printed; with --no-file it is shown this once instead, for your server\'s secrets. Needs a recent sign-in. A server that counts usage or holds plan limits: --privilege billing.usage:write. Privileges are set when the key is made: to add one, make a new key and revoke the old one. See `bridge guide billing`. A SvelteKit app that builds its pages on the server (SSR on: pages, no `ssr = false` in the root +layout, not adapter-static, and a hooks.server, +layout.server or +page.server file) also gets BRIDGE_SESSION_SECRET when the file has none (32 random bytes, never shown, never replaced): --session asks for it in any project, --no-session leaves it out')
    .requiredOption('--name <name>', 'What the key is for, such as "API server"')
    .option('--privilege <privilege>', PRIVILEGE_HELP, collect)
    .option('--expires-in-days <days>', 'Days until it expires, 1 to 365 (default 90)', days)
    .option('--file <path>', 'The env file to write, in the project (default: .env.local for Next.js, .env otherwise)')
    .option('--no-file', 'Write no file: show the key this once, to put in your server\'s secrets yourself')
    .option('--replace', 'Replace a different BRIDGE_APP_KEY already in the file')
    .option('--dir <path>', 'The project\'s root folder (default: here)')
    .option('--session', 'Also write BRIDGE_SESSION_SECRET, the server session\'s secret, when the file has none (default: on for a SvelteKit app that builds its pages on the server)')
    .option('--no-session', 'Write no BRIDGE_SESSION_SECRET')
    .action(
      action(deps, async (ctx, opts: { name: string; privilege?: string[]; expiresInDays?: number; file?: string | false; replace?: boolean; dir?: string; session?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        // Everything that could refuse the file is checked before the key is made: a refusal makes no key.
        const plan = opts.file === false ? null : await planSave(resolve(opts.dir ?? '.'), opts.file, 'No key was made.');
        if (plan !== null && plan.hasKey && opts.replace !== true) {
          throw new CliError('conflict', `${plan.name} already has a BRIDGE_APP_KEY. No key was made.`, {
            hint: 'To replace it, run the same command with --replace; to only see a new key, --no-file.',
          });
        }
        if (plan === null && opts.session === true) {
          throw new CliError('invalid', '--session writes BRIDGE_SESSION_SECRET into the env file, and --no-file writes none. No key was made.', { hint: 'Leave out --no-file, or make the secret yourself (32 random bytes) and keep it in the server\'s secrets.' });
        }
        // The session secret: asked for, or a SvelteKit app that builds its pages on the server (its session needs one).
        const projectDir = resolve(opts.dir ?? '.');
        const wantsSession = plan !== null && (opts.session ?? ((await svelteKitMajor(projectDir)) !== null && (await serverUsesOf(projectDir)).includes('server-rendering')));
        const sessionSecret = wantsSession && plan !== null && !plan.hasSessionSecret ? newSessionSecret() : null;
        const made = await keys.create(c, appId, {
          name: opts.name,
          ...(opts.privilege === undefined ? {} : { privileges: opts.privilege }),
          ...(opts.expiresInDays === undefined ? {} : { expiresInDays: opts.expiresInDays }),
        });
        if (plan === null) {
          ctx.io.info('The key is shown this once. Keep it in your server\'s secrets, never in code or in a browser.');
          ctx.io.result(made);
          return;
        }
        const { key: secret, ...listed } = made;
        let gitignoreAdded: boolean;
        try {
          ({ gitignoreAdded } = await writeKey(plan, secret, sessionSecret === null ? [] : [[SESSION_SECRET_VAR, sessionSecret]]));
        } catch (error) {
          // The key is made: shown this once, so it is not lost. The error names the file, never the key.
          ctx.io.info(`Could not write ${plan.name} (${error instanceof Error ? error.message : String(error)}). The key is shown this once: keep it in your server's secrets as BRIDGE_APP_KEY.`);
          ctx.io.result(made);
          return;
        }
        if (gitignoreAdded) ctx.io.info(`Added ${plan.name} to .gitignore.`);
        ctx.io.info(`Wrote the key to ${plan.name} as BRIDGE_APP_KEY (not shown). Keep it on the server, never in a browser.`);
        if (sessionSecret !== null) ctx.io.info(`Wrote a new session secret to ${plan.name} as ${SESSION_SECRET_VAR} (not shown): bridgeHandle({ session: true }) reads it. Production gets its own in the server's secrets.`);
        else if (wantsSession) ctx.io.info(`Kept the ${SESSION_SECRET_VAR} already in ${plan.name}.`);
        const session = sessionSecret !== null ? 'written' : wantsSession ? 'kept' : null;
        ctx.io.result({ ...listed, envFile: plan.name, variable: 'BRIDGE_APP_KEY', ...(session === null ? {} : { sessionSecret: session }) });
      }),
    );
  namesOptionsWhenUnknown(create);

  key
    .command('privileges')
    .description('Every privilege an app key may hold, with what it allows (built-in, Bridge\'s own such as billing.usage:write, and the app\'s own)')
    .action(
      action(deps, async (ctx) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await keys.privileges(c, appId));
      }),
    );

  key
    .command('code')
    .description('A one-time code for an app key, with the command that saves the key into the project: the same answer the MCP tool create_integration_key_code gives an assistant. The code works once, for 5 minutes; the key is made only when `bridge key save` redeems it, and holds what a working integration needs, decided by Bridge. Needs a recent sign-in')
    .option('--name <name>', 'What the key is called in the key list (default "Saved by the CLI")')
    .action(
      action(deps, async (ctx, opts: { name?: string }) => {
        const { c, appId } = await ctx.forApp();
        const issued = await keys.code(c, appId, opts.name);
        ctx.io.result({ code: issued.code, expiresInSeconds: issued.expiresInSeconds, command: issued.command, instruction: KEY_CODE_INSTRUCTION });
      }),
    );

  const save = key
    .command('save')
    .description('Swap a one-time code (from `bridge key code` or the MCP tool create_integration_key_code) for an app key and write it into the project\'s env file as BRIDGE_APP_KEY: .env.local for Next.js, .env otherwise. The file is written readable only by you (0600), added to .gitignore if git would not ignore it, and refused if git tracks it. Prints only "saved": never the key')
    .requiredOption('--code <code>', 'The one-time code')
    .option('--file <path>', 'The env file to write, in the project (default: .env.local for Next.js, .env otherwise)')
    .option('--replace', 'Replace a different BRIDGE_APP_KEY already in the file')
    .option('--dir <path>', 'The project\'s root folder (default: here)')
    .action(
      action(deps, async (ctx, opts: { code: string; file?: string; replace?: boolean; dir?: string }) => {
        const appId = appOfKeyCode(opts.code);
        if (appId === null) throw new CliError('invalid', 'That is not a key code. Ask for a new one: `bridge key code`, or the MCP tool create_integration_key_code.');
        // Everything that could refuse is checked before the code is spent: a refusal leaves the code usable and no key made.
        const plan = await planSave(resolve(opts.dir ?? '.'), opts.file);
        if (plan.hasKey && opts.replace !== true) {
          throw new CliError('conflict', `${plan.name} already has a BRIDGE_APP_KEY. Nothing was saved, and the code still works.`, {
            hint: 'To replace it, run the same command with --replace.',
          });
        }
        // No credential: the code is the secret. No banner either, so the command prints only "saved".
        const discovery = await ctx.discovery();
        const route = ROUTES.keyCodesRedeem;
        const answer = await call<{ key?: unknown }>(ctx.deps.fetch, {
          method: route.method,
          url: discovery.bases[route.service] + fillPath(route.path, { appId }),
          headers: {},
          body: { code: opts.code.trim() },
        }).catch((error: unknown) => {
          // Bridge's refusal says nothing about why (used, expired or unknown); the CLI says what to do, and keeps no body.
          if (!(error instanceof CliError) || error.kind === 'network' || error.kind === 'rate-limited' || error.kind === 'unavailable') throw error;
          throw new CliError(error.kind === 'invalid' ? 'invalid' : error.kind, 'This code cannot be used: it was used, it expired, or it is not one Bridge gave. Nothing was saved.', {
            ...(error.status === undefined ? {} : { status: error.status }),
            hint: 'Ask for a new code: `bridge key code`, or the MCP tool create_integration_key_code. A code works once, for 5 minutes.',
          });
        });
        const key = answer.body?.key;
        if (typeof key !== 'string' || appOfKey(key) !== appId) throw new CliError('misconfigured', 'Bridge did not answer with a key for this app. Nothing was saved; ask for a new code.');
        const { gitignoreAdded } = await writeKey(plan, key);
        if (gitignoreAdded) ctx.io.info(`Added ${plan.name} to .gitignore.`);
        ctx.io.text('saved');
      }),
    );
  namesOptionsWhenUnknown(save);

  key
    .command('revoke <id>')
    .description('Revoke a key: Bridge refuses it within seconds')
    .action(
      action(deps, async (ctx, id: string) => {
        const { c, appId } = await ctx.forApp();
        await keys.revoke(c, appId, id);
        ctx.io.result({ revoked: id });
      }),
    );
}
