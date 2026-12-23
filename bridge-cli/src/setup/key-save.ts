import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { CliError } from '../core/errors.js';
import { withEnvValue } from './env-file.js';
import { APP_KEY_VAR } from './sveltekit-env.js';

/**
 * Saving an app key into a project from a one-time code. The key goes from Bridge's answer straight into the
 * project's env file and nowhere else: never to stdout or stderr, never into an error. Everything that could refuse is
 * checked before the code is spent, so a refusal leaves the code usable and no key made.
 *
 * - The file is the framework's: `.env.local` for Next.js, `.env` for SvelteKit, NestJS and Express (each package's
 *   docs), or `--file`. Every 1.0 package reads the key as `BRIDGE_APP_KEY`.
 * - A file git tracks is refused: the key would be committed.
 * - The file is added to `.gitignore` when git would not ignore it, and the command says so.
 * - The file is written readable and writable only by its owner (0600), through a temporary file renamed over it; a
 *   symlink is refused.
 * - A key already in the file is never replaced without `--replace`.
 */

/** The server session's secret, bridge-svelte's `bridgeHandle({ session: true })` reads it. */
export const SESSION_SECRET_VAR = 'BRIDGE_SESSION_SECRET';

/** A new session secret: 32 random bytes, base64url (43 characters, no `=`, `+` or `/` to quote in .env). */
export const newSessionSecret = (): string => randomBytes(32).toString('base64url');

/** What `bridge key save` writes, and what it found before the code is spent. */
export interface SavePlan {
  readonly projectDir: string;
  /** The env file, absolute. */
  readonly file: string;
  /** The file as the project names it, for `.gitignore` and messages: `.env.local`. */
  readonly name: string;
  /** The file's text now; empty when there is none. */
  readonly before: string;
  /** Whether the file sets BRIDGE_APP_KEY to something already. */
  readonly hasKey: boolean;
  /** Whether the file sets BRIDGE_SESSION_SECRET to something already: never replaced. */
  readonly hasSessionSecret: boolean;
}

/** The env file a project's framework reads: `.env.local` for Next.js, `.env` otherwise. */
export async function envFileFor(projectDir: string): Promise<string> {
  try {
    const pkg = JSON.parse(await readFile(join(projectDir, 'package.json'), 'utf8')) as Record<string, unknown>;
    for (const field of ['dependencies', 'devDependencies']) {
      const deps = pkg[field];
      if (deps !== null && typeof deps === 'object' && 'next' in deps) return '.env.local';
    }
  } catch {
    // No package.json, or not JSON: the plain .env every other package reads.
  }
  return '.env';
}

/** Whether a `.env` text sets `name` to a value (not empty, quotes aside). Names are letters, digits and _. */
export function setsValue(text: string, name: string): boolean {
  const line = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`);
  return text.split(/\r?\n/).some((each) => {
    const found = line.exec(each);
    if (found === null) return false;
    const value = (found[1] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    return value !== '' && !value.startsWith('#');
  });
}

type Git = { code: number | null; missing: boolean };

/** Runs git in the project, to read only; never a shell. `missing` when git is not installed. */
function git(projectDir: string, args: readonly string[]): Promise<Git> {
  return new Promise((done) => {
    execFile('git', [...args], { cwd: projectDir, timeout: 10_000, windowsHide: true }, (error) => {
      if (error === null) return done({ code: 0, missing: false });
      const code = (error as NodeJS.ErrnoException & { code?: unknown }).code;
      done({ code: typeof code === 'number' ? code : null, missing: code === 'ENOENT' });
    });
  });
}

/** Whether git tracks the file (`git ls-files --error-unmatch`); false outside a repository or without git. */
export async function trackedByGit(projectDir: string, name: string): Promise<boolean> {
  return (await git(projectDir, ['ls-files', '--error-unmatch', '--', name])).code === 0;
}

/**
 * Whether git would ignore the file: `git check-ignore`, which reads every pattern (`.env*`, a parent's .gitignore).
 * Outside a repository, or without git, a line of the project's .gitignore that names it.
 */
export async function ignoredByGit(projectDir: string, name: string): Promise<boolean> {
  const asked = await git(projectDir, ['check-ignore', '-q', '--', name]);
  if (asked.code === 0) return true;
  if (asked.code === 1) return false;
  const text = await readFile(join(projectDir, '.gitignore'), 'utf8').catch(() => '');
  return text.split(/\r?\n/).some((line) => [name, `/${name}`].includes(line.trim()));
}

/** Adds the file to the project's .gitignore, making the file when there is none. */
export async function addToGitignore(projectDir: string, name: string): Promise<void> {
  const file = join(projectDir, '.gitignore');
  const before = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const gap = before === '' || before.endsWith('\n') ? '' : '\n';
  await writeFile(file, `${before}${gap}# The app key, saved by bridge key save: never committed.\n/${name}\n`, 'utf8');
}

/**
 * The file `bridge key save` (or `bridge key create`) writes, and what is in it now. Refuses before anything is spent;
 * `unspent` says what the refusal left as it was.
 */
export async function planSave(projectDir: string, given: string | undefined, unspent = 'Nothing was saved, and the code still works.'): Promise<SavePlan> {
  const name = given === undefined ? await envFileFor(projectDir) : given;
  const file = isAbsolute(name) ? name : resolve(projectDir, name);
  const inProject = relative(projectDir, file);
  if (inProject === '' || inProject.startsWith('..') || isAbsolute(inProject)) {
    throw new CliError('invalid', `--file is a file in this project: ${name}`, { hint: 'Run the command in the project\'s root folder.' });
  }
  const shown = inProject.split(sep).join('/');
  let before = '';
  try {
    const info = await lstat(file);
    if (info.isSymbolicLink() || !info.isFile()) throw new CliError('misconfigured', `${shown} is not a plain file (a symlink or a folder); the key is not written there.`);
    before = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (await trackedByGit(projectDir, shown)) {
    throw new CliError('forbidden', `git tracks ${shown}, so the key would be committed. ${unspent}`, {
      hint: `Stop tracking it first (git rm --cached ${shown}, then add it to .gitignore), or pass --file with a file git does not track.`,
    });
  }
  return { projectDir, file, name: shown, before, hasKey: setsValue(before, APP_KEY_VAR), hasSessionSecret: setsValue(before, SESSION_SECRET_VAR) };
}

/** Writes the key into the plan's file, 0600, keeping every other line; adds the file to .gitignore. Says what it did to .gitignore. */
export async function writeKey(plan: SavePlan, key: string, more: readonly (readonly [string, string])[] = []): Promise<{ gitignoreAdded: boolean }> {
  // Ignored first, so the key is never in a file git would pick up, even for a moment.
  const gitignoreAdded = !(await ignoredByGit(plan.projectDir, plan.name));
  if (gitignoreAdded) await addToGitignore(plan.projectDir, plan.name);
  let after = withEnvValue(plan.before, APP_KEY_VAR, key);
  for (const [name, value] of more) after = withEnvValue(after, name, value);
  const temp = join(dirname(plan.file), `.${basename(plan.file)}.${randomBytes(8).toString('hex')}.tmp`);
  const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try {
    await handle.writeFile(after, 'utf8');
    // The umask may have widened or narrowed the mode: it is 0600 whatever it is.
    if (process.platform !== 'win32') await handle.chmod(0o600);
    await handle.sync();
  } catch (error) {
    await handle.close();
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  await handle.close();
  await rename(temp, plan.file);
  if (process.platform !== 'win32') await chmod(plan.file, 0o600);
  return { gitignoreAdded };
}
