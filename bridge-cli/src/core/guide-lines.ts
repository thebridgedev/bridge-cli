import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Fetch } from './http.js';
import { compareVersions } from './updates.js';

/**
 * Which version line of a package's guides a project is on, the same way Bridge's MCP server picks it: the
 * major of the installed package (from the project's package.json); with nothing installed, the major of the version
 * npm's `alpha` tag points to now (`latest` once 1.0 is released); without npm, the newest line known here. Each line of
 * the guides has one folder per package (`v1/bridge-nextjs/`, …, `v1/auth-core/`) with an `about.json` that says what
 * the line expects: its npm name, settings, addresses, topics and the version a topic's guide needs (`minVersion`).
 * Which packages exist comes from there and from npm, never from a list in the CLI: a framework is only a folder name.
 */

/** The npm tag a fresh project installs from: `alpha` while 1.0 is in alpha. */
export const CURRENT_TAG = 'alpha';
/** The line used when npm cannot be reached and nothing is installed. */
export const NEWEST_KNOWN_LINE = 1;
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org';

/** The frameworks a guide can be asked for; `javascript` is auth-core, for any other JavaScript app. */
export const GUIDE_FRAMEWORKS = ['svelte', 'react', 'angular', 'nextjs', 'nestjs', 'express', 'javascript'] as const;
export type GuideFramework = (typeof GUIDE_FRAMEWORKS)[number];
export const isGuideFramework = (name: string): name is GuideFramework => (GUIDE_FRAMEWORKS as readonly string[]).includes(name);
/** The framework's package folder in a line of the guides. */
export const folderOf = (framework: GuideFramework): string => (framework === 'javascript' ? 'auth-core' : `bridge-${framework}`);
/** The framework's package on npm, by Bridge's naming rule; about.json's `package` is the one shown. */
export const npmNameOf = (framework: GuideFramework): string => (framework === 'javascript' ? '@nebulr-group/bridge-auth-core' : `@nebulr-group/bridge-${framework}`);

/** A version as package.json writes it (`^1.0.0-alpha.17`, `~0.9.5`) without its range: `1.0.0-alpha.17`. Null when it is no version. */
export function plainVersion(value: string): string | null {
  const match = /^[\s^~>=v]*(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(value);
  if (match === null) return null;
  const part = (each: string | undefined) => (each === undefined || each === 'x' || each === '*' ? '0' : each);
  return `${match[1] as string}.${part(match[2])}.${part(match[3])}${match[4] ?? ''}`;
}
/** The version line (major) of a version, or null. */
export const majorOf = (value: string): number | null => {
  const plain = plainVersion(value);
  return plain === null ? null : Number(plain.split('.')[0]);
};
/** Whether `installed` is older than `needs`. */
export const olderThan = (installed: string, needs: string): boolean => {
  const a = plainVersion(installed);
  const b = plainVersion(needs);
  return a !== null && b !== null && compareVersions(a, b) < 0;
};

/** The version of a package a project has: the one installed in node_modules, else the one its package.json asks for. */
export async function installedVersion(projectDir: string, name: string): Promise<string | null> {
  const readJson = async (file: string): Promise<Record<string, unknown> | null> => {
    try {
      const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
      return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const installed = await readJson(join(projectDir, 'node_modules', ...name.split('/'), 'package.json'));
  if (typeof installed?.['version'] === 'string' && majorOf(installed['version']) !== null) return installed['version'];
  const pkg = await readJson(join(projectDir, 'package.json'));
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const deps = pkg?.[field];
    const asked = deps !== null && typeof deps === 'object' ? (deps as Record<string, unknown>)[name] : undefined;
    if (typeof asked === 'string' && majorOf(asked) !== null) return asked;
  }
  return null;
}

/** The version npm's current tag points to for a package, or null when npm cannot say (offline, unknown package). */
export async function newestVersion(fetchFn: Fetch, registry: string, name: string): Promise<string | null> {
  try {
    const response = await fetchFn(`${registry.replace(/\/+$/, '')}/-/package/${name}/dist-tags`, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(3_000) });
    if (!response.ok) return null;
    const tags = (await response.json()) as unknown;
    const version = tags !== null && typeof tags === 'object' ? (tags as Record<string, unknown>)[CURRENT_TAG] : undefined;
    return typeof version === 'string' && plainVersion(version) !== null ? version : null;
  } catch {
    return null;
  }
}

export interface About {
  readonly package: string;
  readonly tag: string;
  readonly topics: readonly string[];
  readonly minVersion: Readonly<Record<string, string>>;
}

const topicName = (topic: string): string => (topic === 'sdk-auth' ? 'auth' : topic);

/** An about.json read leniently: fields it does not know are ignored; without a package name it is no about.json. */
export function parseAbout(text: string): About | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object') return null;
  const doc = raw as Record<string, unknown>;
  if (typeof doc['package'] !== 'string' || doc['package'].trim() === '') return null;
  const min = doc['minVersion'] !== null && typeof doc['minVersion'] === 'object' ? (doc['minVersion'] as Record<string, unknown>) : {};
  return {
    package: doc['package'].trim(),
    tag: typeof doc['tag'] === 'string' && doc['tag'].trim() !== '' ? doc['tag'].trim() : CURRENT_TAG,
    // The SDK sign-in guide (`sdk-auth`) is the auth topic.
    topics: [...new Set(Array.isArray(doc['topics']) ? doc['topics'].filter((each): each is string => typeof each === 'string').map(topicName) : [])],
    minVersion: Object.fromEntries(
      Object.entries(min)
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && plainVersion(entry[1]) !== null)
        .map(([topic, version]) => [topicName(topic), version]),
    ),
  };
}

export interface LinePick {
  readonly framework: GuideFramework;
  readonly installed: string | null;
  /** The version the line was picked from, or null when neither the project nor npm says. */
  readonly version: string | null;
  readonly line: number;
  readonly about: About | null;
  readonly package: string;
  readonly tag: string;
}

/**
 * The line of a framework's package for a project. `readAbout(line)` reads that line's about.json (null when there is
 * none); `newest()` asks npm.
 */
export async function pickLine(
  framework: GuideFramework,
  installed: string | null,
  newest: () => Promise<string | null>,
  readAbout: (line: number) => Promise<About | null>,
): Promise<LinePick> {
  const givenLine = installed === null ? null : majorOf(installed);
  const latest = givenLine === null ? await newest() : null;
  const line = givenLine ?? (latest === null ? null : majorOf(latest)) ?? NEWEST_KNOWN_LINE;
  const about = line === 0 ? null : await readAbout(line);
  return {
    framework,
    installed: givenLine === null ? null : installed,
    version: givenLine === null ? latest : installed,
    line,
    about,
    package: about?.package ?? npmNameOf(framework),
    tag: about?.tag ?? CURRENT_TAG,
  };
}
