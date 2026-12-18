/**
 * `doctor` checks a project's settings against the app, `event auth-attempts` lists one person's sign-ins, `flag eval`
 * works out what a flag gives someone, and `flag init` sets a project up for flags.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { originAllowed, parseEnv } from '../commands/diagnose.command';
import { createFakeBridge, ISSUER, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
let dir: string;
const last = (method: string, part: string) => fake.requests.filter((r) => r.method === method && r.path.includes(part)).pop();
const env = (lines: string[]) => writeFileSync(join(dir, '.env'), lines.join('\n') + '\n');

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  await cli.run(['app', 'use', appId]);
  dir = mkdtempSync(join(tmpdir(), 'bridge-project-'));
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
});

describe('env files and origins', () => {
  it('parses NAME=value lines, quotes, comments and export', () => {
    expect(parseEnv('# c\nA=1\nexport B="two words"\nC=\'x\' \nD=v # note\n\nbad line')).toEqual({ A: '1', B: 'two words', C: 'x', D: 'v' });
  });
  it('an origin is allowed exactly, by subdomain wildcard or by port wildcard', () => {
    expect(originAllowed(['https://app.example.com'], 'https://app.example.com')).toBe(true);
    expect(originAllowed(['https://*.example.com'], 'https://a.example.com')).toBe(true);
    expect(originAllowed(['https://*.example.com'], 'http://a.example.com')).toBe(false);
    expect(originAllowed(['http://localhost:*'], 'http://localhost:5173')).toBe(true);
    expect(originAllowed(['https://app.example.com'], 'https://evil.example.com')).toBe(false);
  });
});

/** The guides and npm, as fakes, in front of the fake Bridge: what `bridge doctor` reads to know what a package expects. */
const ABOUT: Record<string, unknown> = {
  'bridge-svelte': { package: '@nebulr-group/bridge-svelte', line: 1, tag: 'alpha', settings: [{ name: 'PUBLIC_BRIDGE_ISSUER', where: 'browser', secret: false, value: 'issuer' }], addresses: { origin: '{appUrl}', signInReturn: '{appUrl}/auth/session/callback', emailLinks: '{appUrl}/auth' }, topics: ['integration'] },
  'bridge-nextjs': {
    package: '@nebulr-group/bridge-nextjs',
    line: 1,
    tag: 'alpha',
    settings: [
      { name: 'NEXT_PUBLIC_BRIDGE_ISSUER', where: 'browser', secret: false, value: 'issuer' },
      { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save' },
      { name: 'BRIDGE_SESSION_SECRET', where: 'server', secret: true, value: 'generate' },
    ],
    addresses: { origin: '{appUrl}' },
    topics: ['integration'],
  },
  'bridge-express': {
    package: '@nebulr-group/bridge-express',
    line: 1,
    tag: 'alpha',
    settings: [
      { name: 'BRIDGE_ISSUER', where: 'server', secret: false, value: 'issuer' },
      { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save' },
      { name: 'BRIDGE_WEBHOOK_SECRETS', where: 'server', secret: true, value: 'developer', optional: true },
    ],
    addresses: {},
    topics: ['integration'],
  },
  'bridge-angular': {
    package: '@nebulr-group/bridge-angular',
    line: 1,
    tag: 'alpha',
    settings: [
      { name: 'bridgeIssuer', file: 'src/environments/environment.ts', where: 'browser', secret: false, value: 'issuer' },
      { name: 'BRIDGE_ISSUER', where: 'server', secret: false, value: 'issuer', when: 'server-rendering' },
      // A list of conditions: needed if any applies; an unknown one is shown as it is.
      { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save', when: ['server-endpoints', 'server-rendering', 'edge-functions'] },
    ],
    // As the aligned bridge-angular about.json: an address is a string, or { value, when }.
    addresses: { origin: '{appUrl}', signInReturn: { value: '{appUrl}/auth/session/callback', when: 'server-rendering' }, defaultReturn: '{appUrl}/auth/callback', emailLinks: '{appUrl}/auth', odd: 42 },
    topics: ['integration'],
  },
};
// A backend-only package: no app addresses (TBP-1348).
ABOUT['bridge-nestjs'] = {
  package: '@nebulr-group/bridge-nestjs',
  line: 1,
  tag: 'alpha',
  settings: [
    { name: 'BRIDGE_ISSUER', where: 'server', secret: false, value: 'issuer' },
    { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save', optional: true },
    { name: 'BRIDGE_WEBHOOK_SECRETS', where: 'server', secret: true, value: 'developer', optional: true },
  ],
  addresses: {},
  topics: ['integration', 'auth'],
};
// A package that returns sign-ins to the app only when it renders on the server.
ABOUT['bridge-react'] = { package: '@nebulr-group/bridge-react', line: 1, tag: 'alpha', settings: [{ name: 'VITE_BRIDGE_ISSUER', where: 'browser', secret: false, value: 'issuer' }], addresses: { origin: '{appUrl}', signInReturn: { value: '{appUrl}/auth/session/callback', when: ['server-rendering'] } }, topics: ['integration'] };
const TAGS: Record<string, string> = { nestjs: '1.0.0-alpha.11', react: '1.0.0-alpha.5', svelte: '1.0.0-alpha.17', nextjs: '1.0.0-alpha.4', express: '1.0.0-alpha.2', angular: '1.0.0-alpha.3' };
const guidesRead: string[] = [];
const withGuides = (offline = false) => async (url: string, init?: RequestInit): Promise<Response> => {
  if (url.startsWith('https://registry.npmjs.org/') || url.startsWith('https://raw.githubusercontent.com/')) {
    guidesRead.push(url);
    if (offline) throw new TypeError('offline');
    const tag = /bridge-([a-z]+)\/dist-tags$/.exec(url)?.[1];
    if (url.startsWith('https://registry.npmjs.org/')) return tag !== undefined && TAGS[tag] !== undefined ? new Response(JSON.stringify({ alpha: TAGS[tag] }), { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('{}', { status: 404 });
    const folder = /guides\/v1\/([a-z-]+)\/about\.json$/.exec(url)?.[1];
    const about = folder === undefined ? undefined : ABOUT[folder];
    return about === undefined ? new Response('404: Not Found', { status: 404, headers: { 'content-type': 'text/plain' } }) : new Response(JSON.stringify(about), { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  return fake.fetch(url, init);
};

describe('doctor', () => {
  const issuerOf = () => `${ISSUER}/apps/${appId}`;
  const trust = () => ((fake.apps.get(appId) as Record<string, unknown>)['trust'] = { issuer: issuerOf() });

  it('lists every difference with its fix, never a secret value, and exits 1 on an error', async () => {
    trust();
    env(['PUBLIC_BRIDGE_ISSUER=https://other.example/identity-access/apps/x', 'VITE_BRIDGE_APP_ID=someone-else', 'VITE_BRIDGE_API_BASE_URL=https://elsewhere.example', 'PUBLIC_BRIDGE_API_KEY=sk-very-secret']);
    const done = await cli.run(['doctor', '--dir', dir, '--framework', 'svelte'], { fetch: withGuides() });
    expect(done.exitCode).toBe(1);
    const codes = done.data.differences.map((each: { code: string }) => each.code);
    expect(codes.sort()).toEqual(['ISSUER_MISMATCH', 'NO_CALLBACK_URI', 'OLD_PLUGIN_SETTINGS', 'SECRET_IN_PUBLIC_VAR']);
    expect(done.data).toMatchObject({ ok: false, package: '@nebulr-group/bridge-svelte', line: 1, expectedSettings: ['PUBLIC_BRIDGE_ISSUER'] });
    expect(done.data.filesRead).toEqual([join(dir, '.env')]);
    expect(JSON.stringify(done.output)).not.toContain('sk-very-secret');
  });

  it('says ok when the project matches the app, and reads the framework and its line from package.json', async () => {
    await cli.run(['app', 'address', 'add', 'http://localhost:5173/auth/session/callback', '--use', 'sign-in-return']);
    await cli.run(['app', 'address', 'add', 'http://localhost:5173', '--use', 'browser-origin']);
    await cli.run(['app', 'address', 'add', 'http://localhost:5173/auth', '--use', 'email-links']);
    await cli.run(['app', 'default-return', 'http://localhost:5173/auth/session/callback']);
    trust();
    env([`PUBLIC_BRIDGE_ISSUER=${issuerOf()}`]);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@nebulr-group/bridge-svelte': '1.0.0-alpha.17' } }));
    const done = await cli.run(['diagnose', '--dir', dir, '--url', 'http://localhost:5173'], { fetch: withGuides() });
    expect(done.errors).toEqual([]);
    expect(done.data).toMatchObject({ ok: true, differences: [], framework: 'svelte', line: 1 });
    expect(done.exitCode).toBe(0);
    // The addresses the package uses, from the project's own address: a return address the app does not have is named.
    await cli.run(['app', 'address', 'add', 'http://localhost:4000', '--use', 'browser-origin']);
    const other = await cli.run(['diagnose', '--dir', dir, '--url', 'http://localhost:4000'], { fetch: withGuides() });
    expect(other.data.differences.map((each: { code: string; found: string }) => [each.code, each.found])).toEqual([
      ['CALLBACK_NOT_REGISTERED', 'http://localhost:4000/auth/session/callback'],
      ['ADDRESS_NOT_REGISTERED', 'http://localhost:4000/auth'],
    ]);
  });

  it("knows every package from the guides: each line's own settings, a 0.x package, optional and conditional settings; no hand-written list", async () => {
    trust();
    await cli.run(['app', 'address', 'add', 'http://localhost:3000/cb', '--use', 'sign-in-return']);
    await cli.run(['app', 'default-return', 'http://localhost:3000/cb']);
    // Next.js 1.0 reads the issuer, the app key and a session secret: missing ones say how to get them, never asking for a key.
    const next = await cli.run(['doctor', '--dir', dir, '--framework', 'nextjs'], { fetch: withGuides() });
    const missing = next.data.differences.filter((each: { code: string }) => each.code === 'MISSING_VAR');
    expect(missing.map((each: { variable: string }) => each.variable)).toEqual(['NEXT_PUBLIC_BRIDGE_ISSUER', 'BRIDGE_APP_KEY', 'BRIDGE_SESSION_SECRET']);
    expect(missing[1].fix).toContain('bridge key code');
    // The framework is read from the settings the env sets, when package.json has none.
    env([`NEXT_PUBLIC_BRIDGE_ISSUER=${issuerOf()}`, 'BRIDGE_APP_KEY=<set>', 'BRIDGE_SESSION_SECRET=<set>']);
    expect((await cli.run(['doctor', '--dir', dir], { fetch: withGuides() })).data).toMatchObject({ framework: 'nextjs', ok: true });
    // A 0.x package: the old line is the error.
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@nebulr-group/bridge-nextjs': '^0.9.1' } }));
    const zero = await cli.run(['doctor', '--dir', dir], { fetch: withGuides() });
    expect(zero.data.differences.map((each: { code: string }) => each.code)).toContain('PLUGIN_ON_OLD_LINE');
    expect(JSON.stringify(zero.data)).toContain('@nebulr-group/bridge-nextjs@alpha');
    // Express: the optional webhook secret is never an error. Angular: a conditional setting and one in a source file are notes.
    writeFileSync(join(dir, 'package.json'), '{}');
    env([`BRIDGE_ISSUER=${issuerOf()}`, 'BRIDGE_APP_KEY=<set>']);
    const express = await cli.run(['doctor', '--dir', dir, '--framework', 'express'], { fetch: withGuides() });
    expect(express.data).toMatchObject({ ok: true, differences: [], notes: [expect.stringContaining('optional')] });
    env([]);
    const angular = await cli.run(['doctor', '--dir', dir, '--framework', 'angular'], { fetch: withGuides() });
    expect(angular.data).toMatchObject({ ok: true, differences: [] });
    expect(JSON.stringify(angular.data.notes)).toContain('src/environments/environment.ts');
    expect(JSON.stringify(angular.data.notes)).toContain('BRIDGE_ISSUER is not set; it is only needed when: server rendering');
    expect(JSON.stringify(angular.data.notes)).toContain('BRIDGE_APP_KEY is not set; it is only needed when: server endpoints or server rendering or edge functions');
    // Its addresses: a conditional sign-in return missing from the app is a note naming the condition, never an error.
    await cli.run(['app', 'address', 'add', 'http://localhost:4200', '--use', 'browser-origin']);
    await cli.run(['app', 'address', 'add', 'http://localhost:4200/auth', '--use', 'email-links']);
    await cli.run(['app', 'address', 'add', 'http://localhost:4200/auth/callback', '--use', 'sign-in-return']);
    await cli.run(['app', 'default-return', 'http://localhost:4200/auth/callback']);
    const addresses = await cli.run(['doctor', '--dir', dir, '--framework', 'angular', '--url', 'http://localhost:4200'], { fetch: withGuides() });
    expect(addresses.data).toMatchObject({ ok: true, differences: [] });
    expect(JSON.stringify(addresses.data.notes)).toContain("http://localhost:4200/auth/session/callback as the app's signInReturn address only needed when: server rendering");
  });

  it('asks for a sign-in return only when the package lists one: a backend-only NestJS app made from its guide is clean (TBP-1348)', async () => {
    trust();
    env([`BRIDGE_ISSUER=${issuerOf()}`]);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@nebulr-group/bridge-nestjs': '1.0.0-alpha.11' } }));
    const nest = await cli.run(['doctor', '--dir', dir], { fetch: withGuides() });
    expect(nest.errors).toEqual([]);
    expect(nest.data).toMatchObject({ framework: 'nestjs', ok: true, differences: [] });
    expect(JSON.stringify(nest.data)).not.toMatch(/sign-in return|CALLBACK/);
    expect(nest.exitCode).toBe(0);
    // With --url too: it lists no addresses, so none is asked for.
    expect((await cli.run(['doctor', '--dir', dir, '--url', 'http://localhost:3000'], { fetch: withGuides() })).data).toMatchObject({ ok: true, differences: [] });
    // A sign-in return listed only `when` something applies: its absence is a note naming the condition, never an error.
    writeFileSync(join(dir, 'package.json'), '{}');
    env([`VITE_BRIDGE_ISSUER=${issuerOf()}`]);
    const react = await cli.run(['doctor', '--dir', dir, '--framework', 'react'], { fetch: withGuides() });
    expect(react.data).toMatchObject({ ok: true, differences: [] });
    expect(JSON.stringify(react.data.notes)).toContain('The app has no sign-in return address; for @nebulr-group/bridge-react it is only needed when: server rendering');
  });

  it('without the guides, the app checks still run and the answer says what was not checked', async () => {
    trust();
    const done = await cli.run(['doctor', '--dir', dir, '--framework', 'svelte'], { fetch: withGuides(true) });
    expect(done.data.differences.map((each: { code: string }) => each.code)).toEqual(['NO_CALLBACK_URI']);
    expect(JSON.stringify(done.data.notes)).toContain('could not be read from the guides');
  });

  it('an unreadable --env-file and an unknown framework are refused', async () => {
    expect((await cli.run(['doctor', '--dir', dir, '--env-file', '.nope'], { fetch: withGuides() })).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['doctor', '--framework', 'cobol'], { fetch: withGuides() })).error).toMatchObject({ code: 'invalid' });
  });
});

describe('event auth-attempts', () => {
  it('lists the successes and the failures of one person, newest first, with the reason and the fix', async () => {
    fake.addUser?.(appId, { id: 'a'.repeat(24), email: 'pat@customer.example' });
    fake.addEvent(appId, { type: 'identity.sign_in_failed', data: { user: 'a'.repeat(24) } });
    fake.addEvent(appId, { type: 'identity.signed_in', userId: 'a'.repeat(24), workspaceId: 'cust-1', data: { methods: ['pwd'] } });
    const done = await cli.run(['event', 'auth-attempts', '--user', 'pat@customer.example']);
    expect(done.errors).toEqual([]);
    expect(done.data.user).toMatchObject({ exists: true, email: 'pat@customer.example' });
    expect(done.data.attempts.map((each: { outcome: string }) => each.outcome).sort()).toEqual(['failure', 'success']);
    expect(done.data.attempts.find((each: { outcome: string }) => each.outcome === 'failure')).toMatchObject({ reason: 'WRONG_PASSWORD', fix: expect.stringContaining('password reset') });
    expect(last('GET', '/users')?.query.get('email')).toBe('pat@customer.example');
    const byId = await cli.run(['event', 'auth-attempts', '--user', 'a'.repeat(24)]);
    expect(byId.data.user).toMatchObject({ exists: null, userId: 'a'.repeat(24) });
    const nobody = await cli.run(['event', 'auth-attempts', '--user', 'no@one.example']);
    expect(nobody.data.summary.note).toContain('No user with this email exists');
    expect((await cli.run(['event', 'auth-attempts', '--user', 'not an id'])).error).toMatchObject({ code: 'invalid' });
  });
});

describe('flag eval', () => {
  it('works out the value from the rule, the context and the identity, and says when the rule cannot run', async () => {
    await cli.run(['flag', 'create', 'beta-ui', '--when', 'user.role eq ADMIN']);
    await cli.run(['flag', 'on', 'beta-ui']);
    await cli.run(['flag', 'update', 'beta-ui', '--state', 'on-with-rule']);
    const admin = await cli.run(['flag', 'eval', 'beta-ui', '--context', '{"user.role":"ADMIN"}']);
    expect(admin.errors).toEqual([]);
    expect(admin.data).toMatchObject({ flag: 'beta-ui', enabled: true, value: true, result: { reason: 'TARGETING_MATCH', matched: true } });
    const other = await cli.run(['flag', 'eval', 'beta-ui', '--context', '{"user":{"role":"MEMBER"}}', '--identity', 'u-1']);
    expect(other.data).toMatchObject({ enabled: false, context: { identity: 'u-1' } });
    expect((await cli.run(['flag', 'eval', 'beta-ui', '--context', '[1]'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['flag', 'eval', 'beta-ui', '--context', '{nope'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['flag', 'eval', 'nobody'])).error).toMatchObject({ code: 'not-found' });
    await cli.run(['flag', 'off', 'beta-ui']);
    expect((await cli.run(['flag', 'eval', 'beta-ui'])).data).toMatchObject({ enabled: false, state: 'off' });
  });
});

describe('flag init', () => {
  it('finds the framework, writes the config, never overwrites one without --force, and says what to install and read', async () => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@sveltejs/kit': '2', svelte: '5' } }));
    const done = await cli.run(['flag', 'init', '--cwd', dir], { fetch: withGuides() });
    expect(done.errors).toEqual([]);
    // What to install is the package of the line a fresh project gets, from npm and the guides.
    expect(done.data).toMatchObject({ framework: 'svelte', app: { id: appId, name: 'Demo' }, install: { package: '@nebulr-group/bridge-svelte', command: 'npm install @nebulr-group/bridge-svelte@alpha' } });
    expect(done.data.nextSteps[0]).toContain('bridge guide svelte feature-flags');
    // No check after the fact among the steps.
    expect(done.data.nextSteps.join(' ')).not.toContain('doctor');
    const config = JSON.parse(readFileSync(join(dir, 'bridge-flags.config.json'), 'utf8'));
    expect(config).toMatchObject({ appId, appName: 'Demo', framework: 'svelte', provider: { mode: 'frontend' } });
    expect((await cli.run(['flag', 'init', '--cwd', dir], { fetch: withGuides() })).error).toMatchObject({ code: 'conflict' });
    expect((await cli.run(['flag', 'init', '--cwd', dir, '--force', '--framework', 'nestjs'], { fetch: withGuides() })).data.framework).toBe('nestjs');
    expect(JSON.parse(readFileSync(join(dir, 'bridge-flags.config.json'), 'utf8')).provider).toMatchObject({ mode: 'backend' });
    const empty = mkdtempSync(join(tmpdir(), 'bridge-empty-'));
    mkdirSync(empty, { recursive: true });
    expect((await cli.run(['flag', 'init', '--cwd', empty], { fetch: withGuides() })).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['flag', 'init', '--cwd', empty, '--no-config', '--framework', 'react'], { fetch: withGuides() })).data.configFile).toBeNull();
  });
});
