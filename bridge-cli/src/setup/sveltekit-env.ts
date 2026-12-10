import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * SvelteKit 3 reads an environment variable only once the app declares it in `src/env.ts` (`defineEnvVars`); without
 * the declaration `$app/env/*` and `$env/dynamic/*` hold nothing for it, even when it is set. bridge-svelte reads the
 * issuer on the page and the app key on the server, so `bridge app setup` declares both there. SvelteKit 2
 * reads `.env` as it is and needs nothing.
 */

/** The app key's variable: bridge-svelte's server checks tokens with it. */
export const APP_KEY_VAR = 'BRIDGE_APP_KEY';

/**
 * The declarations, as the bridge-svelte docs write them. The key has a schema that accepts no value, so SvelteKit does
 * not ask for it while it builds (a build in CI has no secret); bridge-svelte's server refuses to start without it.
 */
export function declarationsFor(issuerVar: string): [string, string][] {
  return [
    [issuerVar, '{ public: true }'],
    [APP_KEY_VAR, '{ schema: (value) => value }'],
  ];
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
 * Declares the issuer's variable and the app key in the project's `src/env.ts` (or `src/env.js`) on SvelteKit 3 and
 * later. Null on SvelteKit 2 or a project that is not SvelteKit: nothing to do.
 */
export async function declareSvelteKitEnv(projectDir: string, issuerVar: string): Promise<EnvDeclarations | null> {
  const major = await svelteKitMajor(projectDir);
  if (major === null || major < 3) return null;
  const declarations = declarationsFor(issuerVar);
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
