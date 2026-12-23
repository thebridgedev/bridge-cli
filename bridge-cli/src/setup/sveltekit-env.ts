import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * SvelteKit 3 reads an environment variable only once the app declares it in `src/env.ts` (`defineEnvVars`); without
 * the declaration `$app/env/*` and `$env/dynamic/*` hold nothing for it, even when it is set. `bridge app setup` declares
 * there the settings bridge-svelte's about.json lists for the project's setup: the issuer always, a server secret such as
 * the app key only when the project has the server code it is for (its `when`). SvelteKit 2 reads `.env` as it is and
 * needs nothing.
 */

/** The app key's variable: bridge-svelte's server checks tokens with it. */
export const APP_KEY_VAR = 'BRIDGE_APP_KEY';

/** What a SvelteKit project runs on the server, in about.json's `when` words. */
export const SERVER_USES = ['server-endpoints', 'server-rendering'] as const;
export type ServerUse = (typeof SERVER_USES)[number];

/** A setting to declare: its name, whether the browser reads it, and the `when` it is needed under (none: always). */
export interface EnvSetting {
  readonly name: string;
  readonly where: 'server' | 'browser';
  readonly when?: readonly string[];
  /** How its value is found (about.json's `value`): `issuer` for the issuer. */
  readonly value?: string;
  /** Set in another file (e.g. src/environments/environment.ts): never declared in env.ts. */
  readonly file?: string;
}

/** bridge-svelte 1.0's settings, as its about.json lists them: used only when the guides cannot be read. */
export const SVELTE_SETTINGS: readonly EnvSetting[] = [
  { name: 'PUBLIC_BRIDGE_ISSUER', where: 'browser', value: 'issuer' },
  { name: APP_KEY_VAR, where: 'server', when: ['server-endpoints', 'server-rendering'] },
  { name: 'BRIDGE_SESSION_SECRET', where: 'server', when: ['server-rendering'] },
];

/** Whether a setting's `when` applies to a setup that runs `uses` on the server. `server` is any server code. */
export const applies = (when: readonly string[] | undefined, uses: readonly string[]): boolean =>
  when === undefined || when.some((each) => uses.includes(each) || (each === 'server' && uses.length > 0));

/**
 * The declarations for a setup, as the bridge-svelte docs write them: the settings whose `when` applies, the issuer's
 * under `issuerVar`. A server setting has a schema that accepts no value, so SvelteKit does not ask for it while it
 * builds (a build in CI has no secret); bridge-svelte's server refuses to start without the ones it needs.
 */
export function declarationsFor(issuerVar: string, settings: readonly EnvSetting[] = SVELTE_SETTINGS, uses: readonly string[] = SERVER_USES, issuerName = 'PUBLIC_BRIDGE_ISSUER'): [string, string][] {
  const out: [string, string][] = [];
  for (const setting of settings) {
    if (setting.file !== undefined || !applies(setting.when, uses)) continue;
    const name = setting.name === issuerName ? issuerVar : setting.name;
    if (out.some(([each]) => each === name)) continue;
    out.push([name, setting.where === 'browser' ? '{ public: true }' : '{ schema: (value) => value }']);
  }
  if (!out.some(([each]) => each === issuerVar)) out.unshift([issuerVar, '{ public: true }']);
  return out;
}

/**
 * What a SvelteKit project runs on the server, from its files. `server-rendering` (the server session, its sign-in return
 * and its secret) only when SvelteKit builds its pages on the server ({@link rendersPagesOnServer}) and the app has a
 * `+page.server`, `+layout.server` or `hooks.server` file; `server-endpoints` (the app key) for any of those or a
 * `+server` route: with SSR off, or with no pages, they still check tokens, without a session.
 */
export async function serverUsesOf(projectDir: string): Promise<ServerUse[]> {
  const found = new Set<ServerUse>();
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 12) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) await walk(join(dir, entry.name), depth + 1);
      } else if (/^\+server\.[cm]?[jt]s$/.test(entry.name)) found.add('server-endpoints');
      else if (/^(\+page\.server|\+layout\.server|hooks\.server)\.[cm]?[jt]s$/.test(entry.name)) serverCode = true;
    }
  };
  let serverCode = false;
  await walk(join(projectDir, 'src'), 0);
  // The session only where SvelteKit builds the pages on the server and the app runs server code for them: a fresh
  // starter (pages, nothing else yet) is not decided here, and SSR off or an API with no pages never is.
  if (serverCode) found.add((await rendersPagesOnServer(projectDir)) ? 'server-rendering' : 'server-endpoints');
  return SERVER_USES.filter((each) => found.has(each));
}

/**
 * Whether SvelteKit builds the project's pages on the server (SSR on), which is what decides the server session: it has
 * pages (a `+page.svelte`), its root `+layout` does not say `export const ssr = false`, and it is not built with
 * adapter-static. Server files alone decide nothing: an SSR-off app with `+server` routes, or an API with no pages, runs
 * `bridgeHandle({ rules })` without the session.
 */
export async function rendersPagesOnServer(projectDir: string): Promise<boolean> {
  const routes = join(projectDir, 'src', 'routes');
  let pages = false;
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (pages || depth > 12) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) await walk(join(dir, entry.name), depth + 1);
      } else if (/^\+page(@[^.]*)?\.svelte$/.test(entry.name)) pages = true;
    }
  };
  await walk(routes, 0);
  if (!pages) return false;
  for (const name of ['+layout.ts', '+layout.js']) {
    const text = await readFile(join(routes, name), 'utf8').catch(() => '');
    if (/export\s+const\s+ssr\s*(?::[^=]+)?=\s*false\b/.test(text)) return false;
  }
  for (const name of ['svelte.config.js', 'svelte.config.ts', 'svelte.config.mjs', 'vite.config.ts', 'vite.config.js', 'package.json']) {
    const text = await readFile(join(projectDir, name), 'utf8').catch(() => '');
    if (text.includes('@sveltejs/adapter-static')) return false;
  }
  return true;
}

/** The SvelteKit major a project uses: the installed one, else the one its package.json asks for; null for none. */
export async function svelteKitMajor(projectDir: string): Promise<number | null> {
  const installed = await readJson(join(projectDir, 'node_modules', '@sveltejs', 'kit', 'package.json'));
  const version = installed?.['version'];
  if (typeof version === 'string') {
    const major = /^(\d+)\./.exec(version);
    if (major !== null) return Number(major[1]);
  }
  const pkg = await readJson(join(projectDir, 'package.json'));
  for (const field of ['dependencies', 'devDependencies']) {
    const range = (pkg?.[field] as Record<string, unknown> | undefined)?.['@sveltejs/kit'];
    if (typeof range !== 'string') continue;
    const major = /^\s*(?:[\^~]|>=?)?\s*(\d+)/.exec(range);
    if (major !== null) return Number(major[1]);
  }
  return null;
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Whether an env.ts already declares `name` (as a key, quoted or not). Names are checked by the caller: letters, digits, _. */
function declares(text: string, name: string): boolean {
  return new RegExp(`(^|[\\s{,])(['"\`]?)${name}\\2\\s*:`, 'm').test(text);
}

/** A new `src/env.ts` (or `.js`) with the declarations. */
export function newEnvFile(declarations: [string, string][]): string {
  const lines = declarations.map(([name, config]) => `  ${name}: ${config},`);
  return [
    "import { defineEnvVars } from '@sveltejs/kit/env';",
    '',
    '// SvelteKit 3 reads only the variables declared here. Added by `bridge app setup` for The Bridge.',
    'export const variables = defineEnvVars({',
    ...lines,
    '});',
    '',
  ].join('\n');
}

/**
 * The text of an existing env file with the missing declarations added at the top of its `defineEnvVars({ ... })`, or
 * null when it has no such call to add them to (the developer adds them; nothing is guessed). Declarations it has are
 * kept as they are.
 */
export function withDeclarations(text: string, declarations: [string, string][]): { text: string; added: string[] } | null {
  const missing = declarations.filter(([name]) => !declares(text, name));
  if (missing.length === 0) return { text, added: [] };
  const call = /defineEnvVars\s*\(\s*\{/.exec(text);
  if (call === null) return null;
  const at = call.index + call[0].length;
  // Indent like the next declaration in the file, else two spaces.
  const indent = /^\r?\n([ \t]+)\S/.exec(text.slice(at))?.[1] ?? '  ';
  const lines = missing.map(([name, config]) => `\n${indent}${name}: ${config},`).join('');
  return { text: `${text.slice(0, at)}${lines}${text.slice(at)}`, added: missing.map(([name]) => name) };
}

export interface EnvDeclarations {
  /** The file written or to write by hand. */
  readonly file: string;
  /** `created`: a new file; `updated`: declarations added; `kept`: all there; `manual`: the file has no `defineEnvVars({`. */
  readonly status: 'created' | 'updated' | 'kept' | 'manual';
  /** The variables declared by this run. */
  readonly added: string[];
}

/**
 * Declares `declarations` (from `declarationsFor`) in the project's `src/env.ts` (or `src/env.js`) on SvelteKit 3 and
 * later. Null on SvelteKit 2 or a project that is not SvelteKit: nothing to do.
 */
export async function declareSvelteKitEnv(projectDir: string, declarations: [string, string][]): Promise<EnvDeclarations | null> {
  const major = await svelteKitMajor(projectDir);
  if (major === null || major < 3) return null;
  for (const name of ['env.ts', 'env.js']) {
    const file = join(projectDir, 'src', name);
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const changed = withDeclarations(text, declarations);
    if (changed === null) return { file, status: 'manual', added: [] };
    if (changed.added.length === 0) return { file, status: 'kept', added: [] };
    await writeFile(file, changed.text, 'utf8');
    return { file, status: 'updated', added: changed.added };
  }
  const typescript = await exists(join(projectDir, 'tsconfig.json'));
  const file = join(projectDir, 'src', typescript ? 'env.ts' : 'env.js');
  await mkdir(join(projectDir, 'src'), { recursive: true });
  await writeFile(file, newEnvFile(declarations), { encoding: 'utf8', flag: 'wx' });
  return { file, status: 'created', added: declarations.map(([name]) => name) };
}

async function exists(file: string): Promise<boolean> {
  try {
    await readFile(file);
    return true;
  } catch {
    return false;
  }
}
