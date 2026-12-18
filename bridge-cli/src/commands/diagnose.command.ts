import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Command } from 'commander';
import { apps, type App } from '../api/apps.js';
import { listEvents } from '../api/settings.js';
import { CliError } from '../core/errors.js';
import { fillAddresses, whenText, GUIDE_FRAMEWORKS, installedVersion, isGuideFramework, npmNameOf, olderThan, type GuideFramework, type LinePick } from '../core/guide-lines.js';
import { action, type Context, type Deps } from './context.js';
import { lineFor, type ProjectOptions } from './guide.command.js';
import { sinceOf } from './settings.command.js';

/**
 * `bridge doctor` (also `diagnose`): checks a project's Bridge settings against the real app and lists every difference
 * with its fix, from env files it reads here. What the project's package reads comes from the guides, as `bridge guide`
 * reads them: the line of the installed version (else the one npm's `alpha` tag points to) and that line's about.json,
 * with its settings and the app addresses it uses. A package of the 0.x line, a missing setting, another app's issuer,
 * a 0.x setting left over, an address the app has not registered and a secret in a browser bundle are each named with
 * the fix. Names are checked, and values only where they are addresses; a secret's value is never printed.
 * `event auth-attempts` lists one person's sign-ins and why each failure failed.
 */

const PUBLIC_PREFIXES = ['VITE_', 'NEXT_PUBLIC_', 'REACT_APP_', 'PUBLIC_', 'NUXT_PUBLIC_', 'EXPO_PUBLIC_'];
const DEFAULT_ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local'];
/** The 0.x line's settings (an app id, an API base URL, a callback URL): no 1.x package reads them. */
const OLD_LINE_SETTING = /^(?:VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_)?BRIDGE_(?:APP_ID|API_BASE_URL|CALLBACK_URL)$/;
/** A framework package before auth-core, which every one of them builds on. */
const INFER_ORDER: readonly GuideFramework[] = ['nextjs', 'svelte', 'react', 'angular', 'nestjs', 'express', 'javascript'];

const isSecretName = (name: string) => /API_KEY|APP_KEY|SECRET|TOKEN|PASSWORD/i.test(name);
const trimSlash = (value: string) => value.trim().replace(/\/+$/, '');

/** An env file's `NAME=value` lines, comments and blanks left out, quotes taken off. Later files win. */
export function parseEnv(text: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match === null || (match[1] as string).startsWith('#')) continue;
    let value = match[2] as string;
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    found[match[1] as string] = value;
  }
  return found;
}

/** Whether the app lists `origin` as a browser origin: exactly, `https://*.example.com` for a subdomain, `http://localhost:*` for any port. */
export function originAllowed(allowed: readonly string[], origin: string): boolean {
  return allowed.some((entry) => {
    if (entry === origin) return true;
    if (entry.endsWith(':*')) return origin.startsWith(`${entry.slice(0, -2)}:`) || origin === entry.slice(0, -2);
    const wildcard = /^(https?):\/\/\*\.(.+)$/.exec(entry);
    if (wildcard === null) return false;
    try {
      const url = new URL(origin);
      return url.protocol === `${wildcard[1] as string}:` && url.host.endsWith(`.${wildcard[2] as string}`);
    } catch {
      return false;
    }
  });
}

interface Difference {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly variable?: string;
  readonly found?: string;
  readonly expected?: string;
  readonly message: string;
  readonly fix: string;
}

/** Which list of the app's addresses an address use of a line is checked against; other uses are shown, not checked. */
const ADDRESS_USES: Readonly<Record<string, { readonly use: string; readonly code: string }>> = {
  origin: { use: 'browser-origin', code: 'ORIGIN_NOT_ALLOWED' },
  signInReturn: { use: 'sign-in-return', code: 'CALLBACK_NOT_REGISTERED' },
  emailLinks: { use: 'email-links', code: 'ADDRESS_NOT_REGISTERED' },
  defaultReturn: { use: 'default-return', code: 'DEFAULT_RETURN_DIFFERS' },
};

/** The checks, as data: the app, the variables read, the package's line (null when unknown), the project's address. Pure. */
export function diagnose(app: App, env: Readonly<Record<string, string>>, pick: LinePick | null, appUrl: string | null = null): { ok: boolean; differences: Difference[]; notes: string[] } {
  const has = (name: string) => (env[name] ?? '').trim() !== '';
  const value = (name: string) => (env[name] ?? '').trim();
  const differences: Difference[] = [];
  const notes: string[] = [];
  const addresses = app.addresses ?? [];
  const listed = (use: string) => addresses.filter((each) => each.uses.includes(use as never)).map((each) => each.url);
  const returns = listed('sign-in-return');
  const issuer = typeof app.trust?.issuer === 'string' ? trimSlash(app.trust.issuer) : undefined;

  for (const name of Object.keys(env)) {
    if (isSecretName(name) && PUBLIC_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      differences.push({ code: 'SECRET_IN_PUBLIC_VAR', severity: 'error', variable: name, message: `${name} is compiled into the browser bundle, so anyone can read the secret it holds.`, fix: `Rename it to a server-only variable, read it only in server code, and rotate the key it exposed: \`bridge key revoke <id>\` then \`bridge key code\`.` });
    }
  }
  const about = pick?.about ?? null;
  // A sign-in return is asked for only when the package's about.json lists one (signInReturn, or a defaultReturn, which
  // must be one): a backend-only package lists none. Listed only `when` something applies, its absence is a note.
  // Without an about.json the package is unknown, and every app that signs people in needs one.
  const needOf = (uses: readonly string[]): { when?: readonly string[] } | null => {
    if (about === null) return {};
    const listed = uses.map((use) => about.addresses[use]).filter((each): each is NonNullable<typeof each> => each !== undefined);
    if (listed.length === 0) return null;
    if (listed.some((each) => each.when === undefined)) return {};
    return { when: [...new Set(listed.flatMap((each) => each.when ?? []))] };
  };
  const returnNeed = needOf(['signInReturn', 'defaultReturn']);
  const defaultNeed = needOf(['defaultReturn']);
  const pkg = pick?.package ?? 'the package';
  if (returnNeed !== null && returns.length === 0) {
    const fix = "Add your project's callback with `bridge app address add <url> --use sign-in-return`.";
    if (returnNeed.when !== undefined) notes.push(`The app has no sign-in return address; for ${pkg} it is only ${whenText(returnNeed.when)}. If the project does that: ${fix}`);
    else differences.push({ code: 'NO_CALLBACK_URI', severity: 'error', message: 'The app has no sign-in return address, so every sign-in that returns to the app is refused.', fix });
  } else if (returnNeed !== null && defaultNeed !== null && (app.defaultReturn === null || app.defaultReturn === undefined)) {
    const fix = 'Choose one: `bridge app default-return <url>`.';
    if (defaultNeed.when !== undefined) notes.push(`The app has no default sign-in return; for ${pkg} it is only ${whenText(defaultNeed.when)}. If the project does that: ${fix}`);
    else differences.push({ code: 'NO_DEFAULT_CALLBACK', severity: 'warning', message: 'The app has no default sign-in return, so a sign-in that names none has nowhere to return to.', fix });
  }
  if (pick !== null && about !== null) {
    const own = new Set(about.settings.map((setting) => setting.name));
    for (const setting of about.settings) {
      if (setting.file !== undefined && !/(^|\/)\.env/.test(setting.file)) {
        notes.push(`${setting.name} is set in ${setting.file}, not an env file, so it was not checked.`);
        continue;
      }
      if (!has(setting.name)) {
        // An optional or conditional setting that is missing is never an error.
        if (setting.optional || setting.when !== undefined) {
          notes.push(`${setting.name} is not set; it is ${setting.optional ? 'optional' : `only ${whenText(setting.when ?? [])}`}.`);
          continue;
        }
        const fix =
          setting.value === 'issuer'
            ? `Set ${setting.name}${issuer === undefined ? " to the app's issuer" : `=${issuer}`}, or run \`bridge app setup\`, which writes it.`
            : setting.value === 'key-save'
              ? `Run \`bridge key code\` and the command it gives in the project's folder: it writes ${setting.name} into the env file without printing the key.`
              : setting.value === 'generate'
                ? `Generate a random secret locally and write it straight into the env file as ${setting.name}.`
                : setting.value === 'developer'
                  ? `Copy ${setting.name} from the Bridge dashboard into the env file (the package's guide says where it is shown).`
                  : `Set ${setting.name} as the package's guide says (\`bridge guide ${pick.framework}\`).`;
        differences.push({ code: 'MISSING_VAR', severity: 'error', variable: setting.name, ...(setting.value === 'issuer' && issuer !== undefined ? { expected: issuer } : {}), message: `${pick.package} (line ${String(pick.line)}) reads ${setting.name}, and it is not set.`, fix });
      } else if (setting.value === 'issuer' && issuer !== undefined && trimSlash(value(setting.name)) !== issuer) {
        differences.push({ code: 'ISSUER_MISMATCH', severity: 'error', variable: setting.name, found: trimSlash(value(setting.name)), expected: issuer, message: `${setting.name} is ${trimSlash(value(setting.name))}, but this app's issuer is ${issuer}. Sign-ins would go to another app or another Bridge.`, fix: `Set ${setting.name}=${issuer}, or run \`bridge app setup\`, which writes it. If the project is meant to use another app, run this check against that app (\`--app <id>\`).` });
      }
    }
    const leftover = Object.keys(env).filter((name) => has(name) && OLD_LINE_SETTING.test(name) && !own.has(name));
    if (leftover.length > 0) {
      differences.push({ code: 'OLD_PLUGIN_SETTINGS', severity: 'warning', variable: leftover[0] as string, message: `${leftover.join(', ')} ${leftover.length === 1 ? 'is a setting' : 'are settings'} of the 0.x line, which talks to the old Bridge. ${pick.package} line ${String(pick.line)} reads ${[...own].join(', ') || 'none of them'}.`, fix: `Remove ${leftover.join(', ')}.` });
    }
    for (const [topic, needs] of Object.entries(about.minVersion)) {
      if (pick.installed !== null && olderThan(pick.installed, needs)) {
        differences.push({ code: 'PACKAGE_TOO_OLD_FOR_GUIDE', severity: 'warning', variable: pick.package, found: pick.installed, expected: needs, message: `The ${topic} guide for ${pick.package} needs ${needs} or later.`, fix: `Install ${pick.package}@${pick.tag} before following the ${topic} guide.` });
      }
    }
    if (appUrl === null && Object.keys(about.addresses).length > 0) notes.push("Pass --url (the project's own address) to check the app addresses the package uses.");
    for (const [use, { url, when }] of Object.entries(fillAddresses(about.addresses, appUrl))) {
      const kind = ADDRESS_USES[use];
      if (appUrl === null || kind === undefined || url.includes('{appUrl}')) continue;
      const registered = kind.use === 'browser-origin' ? originAllowed(listed('browser-origin'), url) : kind.use === 'default-return' ? trimSlash(app.defaultReturn ?? '') === trimSlash(url) : listed(kind.use).map(trimSlash).includes(trimSlash(url));
      if (registered) continue;
      const fix = kind.use === 'default-return' ? `\`bridge app default-return ${url}\` (register it first as a sign-in return).` : `\`bridge app address add ${url} --use ${kind.use}\`.`;
      if (when !== undefined) {
        // A conditional address missing from the app is never an error: the project may not use what it is for.
        notes.push(`${pick.package} uses ${url} as the app's ${use} address only ${whenText(when)}; the app does not have it registered. If the project uses it: ${fix}`);
        continue;
      }
      differences.push({ code: kind.code, severity: use === 'emailLinks' || use === 'defaultReturn' ? 'warning' : 'error', found: url, message: `${pick.package} uses ${url} as the app's ${use} address, and the app does not have it registered for that.`, fix: `Register it: ${fix}` });
    }
  } else if (pick !== null && pick.line > 0) {
    notes.push(`What line ${String(pick.line)} of ${pick.package} reads could not be read from the guides, so its settings were not checked; \`bridge guide ${pick.framework}\` names them.`);
  }
  return { ok: differences.every((each) => each.severity !== 'error'), differences, notes };
}

async function readEnvFiles(dir: string, files: readonly string[] | undefined): Promise<{ env: Record<string, string>; read: string[] }> {
  const env: Record<string, string> = {};
  const read: string[] = [];
  for (const file of files ?? DEFAULT_ENV_FILES) {
    const path = resolve(dir, file);
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch {
      if (files !== undefined) throw new CliError('invalid', `Could not read ${path}.`);
      continue;
    }
    Object.assign(env, parseEnv(text));
    read.push(path);
  }
  return { env, read };
}

/** The framework of a project: from its Bridge package in package.json, else the line most of whose settings its env sets. */
async function inferFramework(ctx: Context, dir: string, names: readonly string[]): Promise<GuideFramework | undefined> {
  for (const framework of INFER_ORDER) if ((await installedVersion(dir, npmNameOf(framework))) !== null) return framework;
  if (names.length === 0) return undefined;
  let best: { framework: GuideFramework; score: number } | undefined;
  for (const framework of INFER_ORDER) {
    const pick = await lineFor(ctx, framework, { fresh: true }).catch(() => null);
    const score = pick?.about?.settings.filter((setting) => names.includes(setting.name)).length ?? 0;
    if (score > 0 && (best === undefined || score > best.score)) best = { framework, score };
  }
  return best?.framework;
}

export function registerDiagnoseCommands(program: Command, deps: Deps): void {
  program
    .command('doctor')
    .alias('diagnose')
    .description("Check this project's Bridge settings against the app, listing every difference with its fix")
    .option('--env-file <path...>', `Env file(s) to read, later ones winning (default: ${DEFAULT_ENV_FILES.join(', ')} when present)`)
    .option('--framework <name>', `One of: ${GUIDE_FRAMEWORKS.join(', ')} (default: found from package.json or the variable names)`)
    .option('--dir <path>', 'The project directory (default: here)')
    .option('--url <address>', "The project's own address, e.g. http://localhost:5173: checks the app addresses its package uses")
    .action(
      action(deps, async (ctx, opts: { envFile?: string[]; framework?: string; dir?: string; url?: string }) => {
        if (opts.framework !== undefined && !isGuideFramework(opts.framework)) throw new CliError('invalid', `${opts.framework} is not a framework: ${GUIDE_FRAMEWORKS.join(', ')}.`);
        const { c, appId } = await ctx.forApp();
        const app = await apps.get(c, appId);
        const dir = resolve(opts.dir ?? '.');
        const { env, read } = await readEnvFiles(dir, opts.envFile);
        const framework = (opts.framework as GuideFramework | undefined) ?? (await inferFramework(ctx, dir, Object.keys(env).filter((name) => (env[name] ?? '').trim() !== '')));
        let pick: LinePick | null = null;
        const differences: Difference[] = [];
        const unreachable: string[] = [];
        // The guides need the network; without it the app's own checks still run, and the answer says what was not checked.
        const line = async (which: GuideFramework, options: ProjectOptions): Promise<LinePick | null> =>
          lineFor(ctx, which, options).catch((error: unknown) => {
            unreachable.push(`What ${npmNameOf(which)} reads could not be read from the guides (${error instanceof Error ? error.message : String(error)}), so its settings were not checked.`);
            return null;
          });
        if (framework !== undefined) {
          pick = await line(framework, { project: dir });
          if (pick !== null && pick.line === 0) {
            // A 0.x package cannot sign anyone in on this Bridge whatever its settings: that is the error, and the new line's settings are what to check.
            const newest = (await line(framework, { fresh: true })) ?? { ...pick, line: 1, tag: 'alpha', about: null };
            differences.push({ code: 'PLUGIN_ON_OLD_LINE', severity: 'error', variable: pick.package, found: pick.installed ?? '', expected: `${newest.package}@${newest.tag}`, message: `${pick.package}@${pick.installed ?? ''} is of the 0.x line, which talks to the old Bridge, not this one: sign-up and sign-in fail whatever the settings say.`, fix: `Install ${newest.package}@${newest.tag}, then follow \`bridge guide ${framework}\`.` });
            pick = newest.line === 0 ? null : newest;
          }
        }
        const checked = diagnose(app, env, pick, opts.url ?? null);
        const all = [...differences, ...checked.differences];
        const ok = all.every((each) => each.severity !== 'error');
        const settings = pick?.about?.settings.map((setting) => setting.name) ?? [];
        ctx.io.result({
          app: { id: app.id, name: app.name },
          framework: framework ?? null,
          ...(pick === null ? {} : { package: pick.package, line: pick.line, expectedSettings: settings }),
          filesRead: read,
          checkedVariables: Object.keys(env).filter((name) => settings.includes(name) || OLD_LINE_SETTING.test(name) || isSecretName(name)).sort(),
          ok,
          differences: all,
          ...(checked.notes.length + unreachable.length === 0 ? {} : { notes: [...unreachable, ...checked.notes] }),
        });
        if (!ok) ctx.io.setExitCode(1);
      }),
    );

  const event = program.commands.find((each) => each.name() === 'event') as Command;
  event
    .command('auth-attempts')
    .description("A person's recent sign-in attempts, newest first, each failure with its reason and a fix")
    .requiredOption('--user <email|id>', "The person's email address, or their user id")
    .option('--since <duration>', 'How far back: 24h, 7d, 2w or an ISO date')
    .option('--limit <n>', 'Most attempts to return (default 20, at most 100)', (value) => Number.parseInt(value, 10))
    .action(
      action(deps, async (ctx, opts: { user: string; since?: string; limit?: number }) => {
        const needle = opts.user.trim();
        const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
        const byEmail = needle.includes('@');
        if (!byEmail && !/^[0-9a-f]{24}$/i.test(needle)) throw new CliError('invalid', `"${needle}" is neither an email address nor a user id.`, { hint: 'Give the email, such as jane@example.com.' });
        const { c, appId } = await ctx.forApp();
        const from = opts.since === undefined ? undefined : sinceOf(opts.since, deps.now?.() ?? Date.now());
        const found = byEmail ? ((await c.person<{ id: string; email: string; suspended?: boolean; workspaces?: { status: string }[] }[]>('usersList', { params: { appId }, query: { email: needle } })).body[0] ?? null) : null;
        const userId = byEmail ? (found?.id ?? null) : needle;
        const attempts: { at: string; method: string | null; tenantId: string | null; outcome: 'success' | 'failure'; reason?: string; explanation?: string; fix?: string }[] = [];
        if (userId !== null) {
          const window = from === undefined ? {} : { from };
          const [failed, signedIn] = await Promise.all([listEvents(c, appId, { ...window, type: 'identity.sign_in_failed', limit: 500 }), listEvents(c, appId, { ...window, type: 'identity.signed_in', userId, limit })]);
          for (const each of failed) {
            if (each.data['user'] === userId) attempts.push({ at: each.time, method: 'password', tenantId: null, outcome: 'failure', reason: 'WRONG_PASSWORD', explanation: 'The password did not match.', fix: 'Check the password, or send the person a password reset (forgot password on the sign-in page).' });
          }
          for (const each of signedIn) {
            const methods = Array.isArray(each.data['methods']) ? (each.data['methods'] as string[]) : [];
            attempts.push({ at: each.time, method: methods.includes('pwd') ? 'password' : (methods[0] ?? null), tenantId: each.workspaceId, outcome: 'success' });
          }
        }
        attempts.sort((a, b) => b.at.localeCompare(a.at));
        const shown = attempts.slice(0, limit);
        const notes: string[] = [];
        if (byEmail && found === null) notes.push('No user with this email exists in this app. Sign-ins tried on an address with no account are logged without the address, so they cannot be listed here.');
        if (shown.length === 0 && (found !== null || !byEmail)) notes.push('No sign-in attempts recorded in this window. Attempts reach the log a few seconds after they happen.');
        ctx.io.result({
          user: { query: needle, exists: byEmail ? found !== null : null, userId, email: found?.email ?? (byEmail ? needle.toLowerCase() : null), activeWorkspaces: found?.workspaces === undefined ? null : found.workspaces.filter((each) => each.status === 'active').length, suspended: found?.suspended ?? null },
          since: from ?? null,
          attempts: shown,
          summary: { total: shown.length, failures: shown.filter((each) => each.outcome !== 'success').length, lastOutcome: shown[0]?.outcome ?? null, ...(notes.length === 0 ? {} : { note: notes.join(' ') }) },
          notAvailable: ['Refusals other than a wrong password (a paused or locked address, a suspended person, a workspace they may not enter) are not in the app\'s log yet.'],
        });
      }),
    );
}
