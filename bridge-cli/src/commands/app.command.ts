import type { Command } from 'commander';
import { dirname, resolve } from 'node:path';
import { ADDRESS_USES, apps, checkUses, type AddressUse, type AppFields } from '../api/apps.js';
import { CliError } from '../core/errors.js';
import { normalizeIssuer, secureUrl } from '../core/urls.js';
import { setEnvValue } from '../setup/env-file.js';
import { applies, APP_KEY_VAR, declarationsFor, declareSvelteKitEnv, newEnvFile, serverUsesOf, svelteKitMajor, SERVER_USES, SVELTE_SETTINGS, type EnvSetting } from '../setup/sveltekit-env.js';
import { lineFor } from './guide.command.js';
import { detectFramework, fillAddresses, GUIDE_FRAMEWORKS, isGuideFramework, whenText, type About, type GuideFramework } from '../core/guide-lines.js';
import { action, collect, type Deps } from './context.js';
import { registerNativeAppsCommands } from './native-apps.command.js';
import { registerTrafficLimitCommands } from './traffic-limit.command.js';
import { registerYourAppCommands } from './your-app.command.js';

interface ProfileOptions {
  name?: string;
  logo?: string;
  website?: string;
  privacyPolicy?: string;
  termsOfService?: string;
  supportContact?: string;
}

/** The longest support contact Bridge takes (an email address's own limit). */
const SUPPORT_CONTACT_MAX = 320;

/** A support contact is an email address or an https address: the suspended message shows it to the person. */
export function checkSupportContact(typed: string): string {
  const value = typed.trim();
  const email = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(value);
  let https = false;
  try {
    const url = new URL(value);
    https = url.protocol === 'https:' && url.hostname.includes('.');
  } catch {
    https = false;
  }
  if (value.length > SUPPORT_CONTACT_MAX || !(email || https)) {
    throw new CliError('invalid', `--support-contact is an email address (support@example.com) or an https address (https://example.com/help), at most ${String(SUPPORT_CONTACT_MAX)} characters, or "none": ${typed}`);
  }
  return value;
}

/** The profile fields given; "none" clears one. */
function profile(opts: ProfileOptions): AppFields {
  const fields: Record<string, string | null> = {};
  if (opts.supportContact !== undefined) fields['supportContact'] = opts.supportContact === 'none' ? null : checkSupportContact(opts.supportContact);
  for (const name of ['logo', 'website', 'privacyPolicy', 'termsOfService'] as const) {
    const value = opts[name];
    if (value !== undefined) fields[name] = value === 'none' ? null : value;
  }
  return { ...(opts.name === undefined ? {} : { name: opts.name }), ...fields };
}

const withProfileOptions = (cmd: Command) =>
  cmd
    .option('--logo <url>', 'Logo address ("none" clears it)')
    .option('--website <url>', 'Website ("none" clears it)')
    .option('--privacy-policy <url>', 'Privacy policy ("none" clears it)')
    .option('--terms-of-service <url>', 'Terms of service ("none" clears it)')
    .option('--support-contact <email|url>', 'Where a suspended person turns for help: an email address or an https address ("none" clears it)');

/** about.json's address uses, as the app's address uses. */
const ABOUT_USES: Readonly<Record<string, AddressUse>> = { origin: 'browser-origin', signInReturn: 'sign-in-return', defaultReturn: 'sign-in-return', emailLinks: 'email-links' };
const OPTION_OF: Readonly<Record<string, string>> = { 'browser-origin': '--browser-origin', 'sign-in-return': '--sign-in-return', 'email-links': '--email-links' };

/** A template's address as a pattern: `{appUrl}` is any origin. */
const templateMatches = (template: string, url: string): boolean => {
  const trim = (each: string) => each.trim().replace(/\/+$/, '');
  const pattern = trim(template).split('{appUrl}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('https?://[^/]+');
  return new RegExp(`^${pattern}$`).test(trim(url));
};

/**
 * The addresses `app create` registers: with the package's about.json, exactly the ones it lists (filled from the app's
 * own address; one listed only `when` something applies is a note, not registered), and an address typed in must be
 * one it lists. Without an about.json, only the addresses typed in.
 */
export function addressPlan(
  about: About | null,
  pkg: string | null,
  appUrl: string | null,
  typed: { signInReturn: readonly string[]; emailLinks: readonly string[]; browserOrigin: readonly string[] },
): { addresses: { url: string; uses: AddressUse[] }[]; defaultReturn?: string; notes: string[] } {
  const byUrl = new Map<string, Set<AddressUse>>();
  const add = (url: string, use: AddressUse) => byUrl.set(url, (byUrl.get(url) ?? new Set<AddressUse>()).add(use));
  const given: [string, AddressUse][] = [...typed.signInReturn.map((url): [string, AddressUse] => [url, 'sign-in-return']), ...typed.emailLinks.map((url): [string, AddressUse] => [url, 'email-links']), ...typed.browserOrigin.map((url): [string, AddressUse] => [url, 'browser-origin'])];
  const notes: string[] = [];
  let defaultReturn: string | undefined;
  if (about !== null) {
    const name = pkg ?? about.package;
    for (const [url, use] of given) {
      const listed = Object.entries(about.addresses).filter(([each]) => ABOUT_USES[each] === use).map(([, address]) => address.value);
      if (listed.length === 0) throw new CliError('invalid', `${name} lists no ${use} address, so ${OPTION_OF[use] ?? use} ${url} would be unused configuration. Addresses come from the package's guide (its about.json) and are never guessed.`, { hint: `Leave ${OPTION_OF[use] ?? use} out; \`bridge guide <framework>\` names the addresses the package uses.` });
      if (!listed.some((template) => templateMatches(template, url))) throw new CliError('invalid', `${name}'s guide names ${listed.join(' or ')} as its ${use} address, not ${url}. Give only the exact address the guide names, or --url <your app's address> to fill it in.`);
      add(url, use);
    }
    if (appUrl !== null) {
      for (const [use, { url, when }] of Object.entries(fillAddresses(about.addresses, appUrl))) {
        const kind = ABOUT_USES[use];
        if (kind === undefined) continue;
        if (when !== undefined) {
          notes.push(`${name} uses ${url} as its ${use} address only ${whenText(when)}; it was not registered. If the project does that: \`bridge app address add ${url} --use ${kind}\`.`);
          continue;
        }
        add(url, kind);
        if (use === 'defaultReturn') defaultReturn = url;
      }
    }
    if (defaultReturn === undefined && about.addresses['defaultReturn'] === undefined) defaultReturn = typed.signInReturn[0];
    else if (defaultReturn === undefined) defaultReturn = typed.signInReturn.find((url) => templateMatches((about.addresses['defaultReturn'] as { value: string }).value, url));
  } else {
    for (const [url, use] of given) add(url, use);
    defaultReturn = typed.signInReturn[0];
  }
  const addresses = [...byUrl].map(([url, uses]) => ({ url, uses: checkUses([...uses]) as AddressUse[] }));
  return { addresses, ...(defaultReturn === undefined ? {} : { defaultReturn }), notes };
}

/**
 * The addresses `app setup` registers: those the package's about.json lists, filled from the app's own address; one
 * listed only `when` something applies only when it applies to the setup (else a note). `--auth-path` moves the
 * email-links page the guide names. Without an about.json or the app's address: none.
 */
export function setupAddresses(about: About | null, pkg: string | null, appUrl: string | null, serverUses: readonly string[], authPath: string | undefined): { addresses: { url: string; uses: AddressUse[] }[]; defaultReturn?: string; notes: string[] } {
  const notes: string[] = [];
  if (about === null || appUrl === null) return { addresses: [], notes };
  const name = pkg ?? about.package;
  if (authPath !== undefined && about.addresses['emailLinks'] === undefined) {
    throw new CliError('invalid', `${name} lists no email-links address, so --auth-path would be unused configuration. Addresses come from the package's guide (its about.json) and are never guessed.`, { hint: 'Leave --auth-path out.' });
  }
  const byUrl = new Map<string, Set<AddressUse>>();
  let defaultReturn: string | undefined;
  for (const [use, { url, when }] of Object.entries(fillAddresses(about.addresses, appUrl))) {
    const kind = ABOUT_USES[use];
    if (kind === undefined) continue;
    const at = use === 'emailLinks' && authPath !== undefined ? `${appUrl}${authPath.replace(/\/+$/, '')}` : url;
    if (when !== undefined && !applies(when, serverUses)) {
      notes.push(`${name} uses ${at} as its ${use} address only ${whenText(when)}; it was not registered. If the project does that, run this again with --server-code, or \`bridge app address add ${at} --use ${kind}\`.`);
      continue;
    }
    byUrl.set(at, (byUrl.get(at) ?? new Set<AddressUse>()).add(kind));
    if (use === 'defaultReturn') defaultReturn = at;
  }
  return { addresses: [...byUrl].map(([url, uses]) => ({ url, uses: [...uses] })), ...(defaultReturn === undefined ? {} : { defaultReturn }), notes };
}

/** `--server-code`: none, or endpoints and rendering (comma-separated), as about.json's `when` words. */
function serverUsesGiven(typed: string): string[] {
  const words = typed.split(',').map((each) => each.trim().toLowerCase()).filter((each) => each !== '');
  if (words.length === 1 && (words[0] === 'none' || words[0] === 'browser')) return [];
  const uses = words.map((each) => (each.startsWith('server-') ? each : `server-${each}`));
  const wrong = uses.filter((each) => !(SERVER_USES as readonly string[]).includes(each));
  if (words.length === 0 || wrong.length > 0) throw new CliError('invalid', `--server-code is none, endpoints, rendering or endpoints,rendering: ${typed}`);
  return [...new Set(uses)];
}

const USES = `one of ${ADDRESS_USES.join(', ')}; repeat for several`;

export function registerAppCommands(program: Command, deps: Deps): void {
  const app = program.command('app').description('Your apps: create them, choose the one commands act on, set their addresses');

  app
    .command('list')
    .description('The apps of your workspace')
    .action(
      action(deps, async (ctx) => {
        const c = await ctx.client();
        const current = (await ctx.settings()).apps?.[await ctx.issuer()];
        const listed = await apps.list(c);
        await ctx.config.update((settings) => {
          settings.appNames = { ...settings.appNames, ...Object.fromEntries(listed.map((each) => [each.id, each.name])) };
        });
        ctx.io.result(listed.map((each) => ({ ...each, current: each.id === current })));
      }),
    );

  withProfileOptions(
    app
      .command('create')
      .description("Create an app, and choose it for the commands that follow. Its addresses come from the project's Bridge package guide (its about.json) and are never guessed: with the framework known (from package.json in --dir, or --framework) and --url, it registers exactly the addresses that package lists, and none for a backend-only package such as NestJS or Express; otherwise none, and it names the command that registers them later")
      .requiredOption('--name <name>', 'The app\'s name')
      .option('--framework <name>', `The project's framework, when its package.json does not say: ${GUIDE_FRAMEWORKS.join(', ')}`)
      .option('--dir <path>', "The project's folder, whose package.json names its Bridge package (default: here)")
      .option('--url <origin>', "The project's own address, e.g. http://localhost:5173: fills in the addresses its package's guide names")
      .option('--sign-in-return <url>', "Only the exact address the package's guide names as its sign-in return; never a guess. Usually not needed: --url takes it from the guide", collect)
      .option('--email-links <url>', "Only the exact address the package's guide names for email links; never a guess. Usually not needed: --url takes it from the guide", collect)
      .option('--browser-origin <origin>', "Only the exact origin the package's guide names; never a guess. Usually not needed: --url takes it from the guide", collect)
      .option('--mode <mode>', 'development | production (default: follows the main address)')
      .option('--main <origin>', 'The main address: its domain is where passkeys belong (listed if it is not)')
      .option('--no-use', 'Create it without choosing it'),
  ).action(
    action(deps, async (ctx, opts: ProfileOptions & { signInReturn?: string[]; emailLinks?: string[]; browserOrigin?: string[]; use?: boolean; mode?: string; main?: string; framework?: string; dir?: string; url?: string }) => {
      if (opts.mode !== undefined && opts.mode !== 'development' && opts.mode !== 'production') throw new CliError('invalid', `--mode is development or production: ${opts.mode}`);
      if (opts.framework !== undefined && !isGuideFramework(opts.framework)) throw new CliError('invalid', `${opts.framework} is not a framework: ${GUIDE_FRAMEWORKS.join(', ')}.`);
      let appUrl: string | null = null;
      if (opts.url !== undefined) {
        const parsed = secureUrl(opts.url);
        if (parsed === null || parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') throw new CliError('invalid', `--url is your app's origin, https (http only on localhost), with no path: ${opts.url}`);
        appUrl = parsed.origin;
      }
      const dir = resolve(opts.dir ?? '.');
      const framework = (opts.framework as GuideFramework | undefined) ?? (await detectFramework(dir));
      const pick = framework === undefined ? null : await lineFor(ctx, framework, { project: dir }).catch(() => null);
      const about = pick?.about ?? null;
      const plan = addressPlan(about, pick?.package ?? null, appUrl, { signInReturn: opts.signInReturn ?? [], emailLinks: opts.emailLinks ?? [], browserOrigin: opts.browserOrigin ?? [] });
      const c = await ctx.client();
      const made = await apps.create(c, {
        ...profile(opts),
        name: opts.name as string,
        ...(plan.addresses.length === 0 ? {} : { addresses: plan.addresses }),
        ...(plan.defaultReturn === undefined ? {} : { defaultReturn: plan.defaultReturn }),
        ...(opts.mode === undefined ? {} : { mode: opts.mode as 'development' | 'production' }),
        ...(opts.main === undefined ? {} : { main: opts.main }),
      });
      if (opts.use !== false) {
        const issuer = await ctx.issuer();
        await ctx.config.update((settings) => {
          settings.apps = { ...settings.apps, [issuer]: made.id };
          settings.appNames = { ...settings.appNames, [made.id]: made.name };
        });
        ctx.io.info(`Created ${made.name} (${made.id}); commands now act on it.`);
      }
      const later = "`bridge doctor --url <your app's address>` in the project names each address its Bridge package uses, with the command that registers it";
      if (about === null && plan.addresses.length === 0) {
        ctx.io.info(framework === undefined
          ? `No Bridge package was found in ${dir} (and no --framework given), so no addresses were registered: they come from the package's guide and are never guessed. Once the package is installed, ${later}.`
          : `The guide for ${pick?.package ?? framework} could not be read, so no addresses were registered: they come from the guide and are never guessed. Later, ${later}.`);
      } else if (about !== null && Object.keys(about.addresses).length === 0) {
        ctx.io.info(`${about.package} lists no app addresses (a backend-only package), so none were registered.`);
      } else if (about !== null && appUrl === null && plan.addresses.length === 0) {
        ctx.io.info(`No addresses were registered: ${about.package}'s guide names them from the app's own address, and no --url was given. Now ${later}.`);
      }
      for (const note of plan.notes) ctx.io.info(note);
      ctx.io.result(made);
    }),
  );

  app
    .command('use <id>')
    .description('Choose the app the commands act on')
    .action(
      action(deps, async (ctx, id: string) => {
        const c = await ctx.client();
        const found = await apps.get(c, id);
        const issuer = await ctx.issuer();
        await ctx.config.update((settings) => {
          settings.apps = { ...settings.apps, [issuer]: found.id };
          settings.appNames = { ...settings.appNames, [found.id]: found.name };
        });
        ctx.io.info(`Commands now act on ${found.name} (${found.id}).`);
        ctx.io.result({ id: found.id, name: found.name });
      }),
    );

  app
    .command('get')
    .description('The app: its addresses, profile and how its tokens are checked')
    .action(
      action(deps, async (ctx) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await apps.get(c, appId));
      }),
    );

  withProfileOptions(app.command('update').description('Rename the app or change its public profile').option('--name <name>', 'The app\'s name')).action(
    action(deps, async (ctx, opts: ProfileOptions) => {
      const fields = profile(opts);
      if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change: give --name, --logo, --website, --privacy-policy, --terms-of-service or --support-contact.');
      const { c, appId } = await ctx.forApp();
      ctx.io.result(await apps.update(c, appId, fields));
    }),
  );

  app
    .command('delete')
    .description('Delete the app. Its keys, plans and flags go with it')
    .requiredOption('--yes', 'Confirm the deletion')
    .action(
      action(deps, async (ctx) => {
        const { c, appId } = await ctx.forApp();
        const issuer = await ctx.issuer();
        const answer = await apps.remove(c, appId);
        await ctx.config.update((settings) => {
          if (settings.apps?.[issuer] === appId) delete settings.apps[issuer];
        });
        ctx.io.result(answer ?? { deleted: appId });
      }),
    );

  app
    .command('default-return <url>')
    .description('The sign-in return used when a sign-in names none ("none" clears it). It must be one of the app\'s sign-in returns')
    .action(
      action(deps, async (ctx, url: string) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await apps.update(c, appId, { defaultReturn: url === 'none' ? null : url }));
      }),
    );

  app
    .command('setup')
    .description("Hook up your project to the app: its issuer into your .env file under the name its Bridge package reads, on SvelteKit 3 the settings bridge-svelte reads for your setup declared in src/env.ts (a server secret such as BRIDGE_APP_KEY only with server code), and, with --url, exactly the app addresses the package's guide (about.json) lists: none for a backend-only package such as NestJS or Express. Addresses are never guessed")
    .option('--url <url>', "Your app's address while developing, e.g. http://localhost:5173: fills in the addresses its package's guide names (without it, none are registered)")
    .option('--auth-path <path>', "Where your app shows Bridge's sign-in pages, when it is not the path the guide names; email links land there. Only for a package whose guide lists an email-links address")
    // Not --env-file: some Node.js versions read that flag anywhere on the command line as their own.
    .option('--dotenv <file>', 'The .env file to write the issuer into', '.env')
    .option('--var <name>', "The variable the SDK reads the issuer from (default: the one the package's guide names, else PUBLIC_BRIDGE_ISSUER)")
    .option('--framework <name>', `The project's framework, when its package.json does not say: ${GUIDE_FRAMEWORKS.join(', ')}`)
    .option('--server-code <uses>', 'What the app runs on the server: none (browser only), endpoints, rendering, or endpoints,rendering (default: on SvelteKit found from the project\'s files, else none). Decides the settings and addresses the guide lists only for those')
    .action(
      action(deps, async (ctx, opts: { url?: string; authPath?: string; dotenv: string; var?: string; framework?: string; serverCode?: string }) => {
        const serverGiven = opts.serverCode === undefined ? undefined : serverUsesGiven(opts.serverCode);
        const devUrl = opts.url === undefined ? null : secureUrl(opts.url);
        if (opts.url !== undefined && (devUrl === null || devUrl.pathname !== '/' || devUrl.search !== '' || devUrl.hash !== '')) {
          throw new CliError('invalid', `--url is your app's origin, https (http only on localhost), with no path: ${opts.url}`);
        }
        if (opts.var !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(opts.var)) throw new CliError('invalid', `--var is a variable name, such as PUBLIC_BRIDGE_ISSUER: ${opts.var}`);
        if (opts.authPath !== undefined && (!opts.authPath.startsWith('/') || opts.authPath.includes('?') || opts.authPath.includes('#'))) {
          throw new CliError('invalid', `--auth-path is a path on your app, such as /auth: ${opts.authPath}`);
        }
        if (opts.framework !== undefined && !isGuideFramework(opts.framework)) throw new CliError('invalid', `${opts.framework} is not a framework: ${GUIDE_FRAMEWORKS.join(', ')}.`);
        const file = resolve(opts.dotenv);
        // The project is the folder the .env file is in: its package says which addresses and settings it uses.
        const projectDir = dirname(file);
        const framework = (opts.framework as GuideFramework | undefined) ?? (await detectFramework(projectDir));
        const pick = framework === undefined ? null : await lineFor(ctx, framework, { project: projectDir }).catch(() => null);
        const about = pick?.about ?? null;
        const serverUses: string[] = serverGiven ?? (framework === 'svelte' || (framework === undefined && (await svelteKitMajor(projectDir)) !== null) ? await serverUsesOf(projectDir) : []);
        // The issuer's variable: the one the package reads for this setup (in an env file), unless --var names another.
        const issuerSettings = about?.settings.filter((each) => each.value === 'issuer') ?? [];
        const inEnv = issuerSettings.find((each) => each.file === undefined && applies(each.when, serverUses));
        const variable = opts.var ?? inEnv?.name ?? (about === null ? 'PUBLIC_BRIDGE_ISSUER' : undefined);
        const { c, appId } = await ctx.forApp();
        const found = await apps.get(c, appId);
        const given = found.trust?.issuer;
        // The app's issuer is on the Bridge this CLI signed in to: the project is pointed at the same server. Written as a URL
        // parser writes it, so nothing but the address reaches the file.
        const signedInTo = new URL(await ctx.issuer()).origin;
        if (typeof given !== 'string' || secureUrl(given) === null || /\s/.test(given)) throw new CliError('misconfigured', `${found.name} (${found.id}) has no issuer yet.`);
        const issuer = normalizeIssuer(given);
        if (new URL(issuer).origin !== signedInTo) {
          throw new CliError('misconfigured', `${found.name}'s issuer is on ${new URL(issuer).origin}, not on ${signedInTo}, which you signed in to.`);
        }
        // The addresses: exactly the ones the package's about.json lists for this setup, never a guess.
        const plan = setupAddresses(about, pick?.package ?? null, devUrl?.origin ?? null, serverUses, opts.authPath);
        const added: { url: string; use: AddressUse }[] = [];
        let latest = found;
        for (const { url, uses } of plan.addresses) {
          for (const use of uses) {
            if ((latest.addresses ?? []).some((each) => each.url === url && each.uses.includes(use))) continue;
            latest = await apps.addAddress(c, appId, url, [use]);
            added.push({ url, use });
          }
        }
        const notes = [...plan.notes];
        let defaultReturnSet: string | undefined;
        if (plan.defaultReturn !== undefined) {
          if (latest.defaultReturn === null || latest.defaultReturn === undefined) {
            latest = await apps.update(c, appId, { defaultReturn: plan.defaultReturn });
            defaultReturnSet = plan.defaultReturn;
          } else if (latest.defaultReturn.replace(/\/+$/, '') !== plan.defaultReturn) {
            notes.push(`The app's default sign-in return is ${latest.defaultReturn}; ${pick?.package ?? 'the package'}'s guide names ${plan.defaultReturn}. It was left as it is: \`bridge app default-return ${plan.defaultReturn}\` changes it.`);
          }
        }
        const later = "`bridge doctor --url <your app's address>` names each address the package uses, with the command that registers it";
        if (about === null) {
          notes.push(framework === undefined
            ? `No Bridge package was found in ${projectDir} (and no --framework given), so no app addresses were registered: they come from the package's guide and are never guessed. Once the package is installed, run this again with --url, or ${later}.`
            : `The guide for ${pick?.package ?? framework} could not be read, so no app addresses were registered: they are never guessed. Later, ${later}.`);
        } else if (Object.keys(about.addresses).length === 0) {
          notes.push(`${about.package} lists no app addresses (a backend-only package), so none were registered.`);
        } else if (devUrl === null) {
          notes.push(`No app addresses were registered: ${about.package}'s guide names them from your app's own address. Run this again with --url <your app's address>.`);
        }
        let changed = false;
        if (variable !== undefined) {
          changed = await setEnvValue(file, variable, issuer);
          ctx.io.info(`${changed ? 'Wrote' : 'Kept'} ${variable}=${issuer} in ${file}.`);
        } else {
          const where = issuerSettings.filter((each) => each.file !== undefined).map((each) => `${each.name} in ${each.file as string}`);
          ctx.io.info(`${about?.package ?? 'The package'} reads the issuer from ${where.join(' or ') || 'its code'}, not an env file, for this setup: set it to ${issuer}. Nothing was written to ${file}.`);
        }
        // SvelteKit 3 reads a variable only once src/env.ts declares it; without it the server's app key reads as empty
        // and every token check is refused. Only the settings bridge-svelte's about.json lists for this setup are
        // declared: a browser-only app gets no server secret.
        const kit = framework === undefined || framework === 'svelte' ? await svelteKitMajor(projectDir) : null;
        let declared: Awaited<ReturnType<typeof declareSvelteKitEnv>> = null;
        if (kit !== null && kit >= 3 && variable !== undefined) {
          const sveltePick = framework === 'svelte' ? pick : await lineFor(ctx, 'svelte', { project: projectDir }).catch(() => null);
          const listed: readonly EnvSetting[] = sveltePick?.about?.settings ?? SVELTE_SETTINGS;
          const issuerName = listed.find((each) => each.where === 'browser' && each.value === 'issuer')?.name ?? 'PUBLIC_BRIDGE_ISSUER';
          const declarations = declarationsFor(variable, listed, serverUses, issuerName);
          const names = declarations.map(([name]) => name);
          declared = await declareSvelteKitEnv(projectDir, declarations);
          if (declared !== null) {
            if (declared.status === 'manual') {
              ctx.io.info(`SvelteKit 3 reads only declared variables, and ${declared.file} has no defineEnvVars({ ... }) to add them to. Declare these yourself:\n${newEnvFile(declarations)}`);
            } else if (declared.status === 'kept') {
              ctx.io.info(`Kept the declarations of ${names.join(' and ')} in ${declared.file}.`);
            } else {
              ctx.io.info(`${declared.status === 'created' ? 'Wrote' : 'Added'} ${declared.added.join(' and ')} to ${declared.file}: SvelteKit 3 reads only declared variables.`);
            }
            const skipped = listed.filter((each) => each.file === undefined && each.where === 'server' && !names.includes(each.name)).map((each) => each.name);
            if (serverUses.length === 0 && skipped.length > 0) {
              ctx.io.info(`${serverGiven === undefined ? 'No server code was found (no +server, +page.server, +layout.server or hooks.server file)' : 'The app runs no server code'}, so ${skipped.join(' and ')} ${skipped.length === 1 ? 'was' : 'were'} not declared: a browser-only app needs no server secret. If it gets server endpoints or rendering, run this again with --server-code endpoints or --server-code rendering.`);
            }
            if (names.includes(APP_KEY_VAR)) ctx.io.info(`Your server checks tokens with the app key: make one with \`bridge key create --name <name>\` and keep it in the server's secrets as ${APP_KEY_VAR}.`);
          }
        }
        for (const each of added) ctx.io.info(`Added ${each.url} as a ${each.use} address of ${found.name}.`);
        if (defaultReturnSet !== undefined) ctx.io.info(`Set ${defaultReturnSet} as ${found.name}'s default sign-in return.`);
        for (const note of notes) ctx.io.info(note);
        ctx.io.result({
          app: { id: found.id, name: found.name },
          issuer,
          envFile: file,
          variable: variable ?? null,
          framework: framework ?? null,
          added,
          ...(defaultReturnSet === undefined ? {} : { defaultReturn: defaultReturnSet }),
          ...(declared === null ? {} : { envDeclarations: declared, serverUses }),
        });
      }),
    );

  const address = app.command('address').description('The app\'s addresses: sign-in returns, email links, browser origins, sign-out and checkout returns');

  address
    .command('list')
    .description('Every address of the app and what it is used for')
    .action(
      action(deps, async (ctx) => {
        const { c, appId } = await ctx.forApp();
        const found = await apps.get(c, appId);
        ctx.io.result({ addresses: found.addresses ?? [], defaultReturn: found.defaultReturn });
      }),
    );

  address
    .command('add <url>')
    .description('Add an address, or add uses to one the app has')
    .requiredOption('--use <use>', USES, collect)
    .action(
      action(deps, async (ctx, url: string, opts: { use: string[] }) => {
        const uses = checkUses(opts.use);
        const { c, appId } = await ctx.forApp();
        const changed = await apps.addAddress(c, appId, url, uses);
        ctx.io.result({ addresses: changed.addresses, defaultReturn: changed.defaultReturn });
      }),
    );

  address
    .command('remove <url>')
    .description('Remove an address, or only some of its uses')
    .option('--use <use>', `Only this use (${USES})`, collect)
    .action(
      action(deps, async (ctx, url: string, opts: { use?: string[] }) => {
        const uses = opts.use === undefined ? [] : checkUses(opts.use);
        const { c, appId } = await ctx.forApp();
        const changed = await apps.removeAddress(c, appId, url, uses);
        ctx.io.result({ addresses: changed.addresses, defaultReturn: changed.defaultReturn });
      }),
    );

  registerYourAppCommands(app, deps);
  registerNativeAppsCommands(app, deps);
  registerTrafficLimitCommands(app, deps);
}
