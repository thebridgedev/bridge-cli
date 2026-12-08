import { InvalidArgumentError, type Command } from 'commander';
import { keys } from '../api/keys.js';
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

  key
    .command('create')
    .description('Make an app key. The secret is shown this once: put it in your server\'s secrets. Needs a recent sign-in. A server that counts usage or holds plan limits: --privilege billing.usage:write. Privileges are set when the key is made: to add one, make a new key and revoke the old one. See `bridge guide billing`')
    .requiredOption('--name <name>', 'What the key is for, such as "production server"')
    .option('--privilege <privilege>', PRIVILEGE_HELP, collect)
    .option('--expires-in-days <days>', 'Days until it expires, 1 to 365 (default 90)', days)
    .action(
      action(deps, async (ctx, opts: { name: string; privilege?: string[]; expiresInDays?: number }) => {
        const { c, appId } = await ctx.forApp();
        const made = await keys.create(c, appId, {
          name: opts.name,
          ...(opts.privilege === undefined ? {} : { privileges: opts.privilege }),
          ...(opts.expiresInDays === undefined ? {} : { expiresInDays: opts.expiresInDays }),
        });
        ctx.io.info('The key is shown this once. Keep it in your server\'s secrets, never in code or in a browser.');
        ctx.io.result(made);
      }),
    );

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
