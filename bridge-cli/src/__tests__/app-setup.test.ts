/** `bridge app setup`: points the developer's project at the app on the Bridge the CLI signed in to. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withEnvValue } from '../setup/env-file';
import { serverUsesOf, svelteKitMajor, withDeclarations } from '../setup/sveltekit-env';
import { BASE, createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let project: string;
let appId: string;

const issuerOf = (id: string, base = BASE) => `${base}/identity-access/apps/${id}`;

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  (fake.apps.get(appId) as Record<string, unknown>)['trust'] = { issuer: issuerOf(appId), audience: BASE };
  expect((await cli.run(['app', 'use', appId])).errors).toEqual([]);
  project = mkdtempSync(join(tmpdir(), 'bridge-cli-project-'));
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
  rmSync(project, { recursive: true, force: true });
});

/** The guides and npm in front of the fake Bridge: bridge-svelte's about.json, as on the guides branch. */
const SVELTE_ABOUT = {
  package: '@nebulr-group/bridge-svelte',
  line: 1,
  tag: 'alpha',
  settings: [
    { name: 'PUBLIC_BRIDGE_ISSUER', where: 'browser', secret: false, value: 'issuer' },
    { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save', when: ['server-endpoints', 'server-rendering'] },
    { name: 'BRIDGE_SESSION_SECRET', where: 'server', secret: true, value: 'generate', when: 'server-rendering' },
  ],
  addresses: { origin: '{appUrl}', signInReturn: { value: '{appUrl}/auth/session/callback', when: 'server-rendering' }, defaultReturn: '{appUrl}/auth/callback', emailLinks: '{appUrl}/auth' },
  topics: ['integration'],
};
/** Backend-only packages: no app addresses; the issuer as BRIDGE_ISSUER. */
const SERVER_ABOUT = (name: string) => ({ package: `@nebulr-group/bridge-${name}`, line: 1, tag: 'alpha', settings: [{ name: 'BRIDGE_ISSUER', where: 'server', secret: false, value: 'issuer' }, { name: 'BRIDGE_APP_KEY', where: 'server', secret: true, value: 'key-save', optional: true }], addresses: {}, topics: ['integration'] });
const ABOUTS: Record<string, unknown> = { 'bridge-svelte': SVELTE_ABOUT, 'bridge-nestjs': SERVER_ABOUT('nestjs'), 'bridge-express': SERVER_ABOUT('express') };
const guides = async (url: string, init?: RequestInit): Promise<Response> => {
  if (url.startsWith('https://registry.npmjs.org/')) return new Response(JSON.stringify({ alpha: '1.0.0-alpha.17' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const folder = /guides\/v1\/([a-z-]+)\/about\.json$/.exec(url)?.[1];
  if (folder !== undefined && ABOUTS[folder] !== undefined) return new Response(JSON.stringify(ABOUTS[folder]), { status: 200, headers: { 'content-type': 'text/plain' } });
  if (url.startsWith('https://raw.githubusercontent.com/')) return new Response('404: Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
  return fake.fetch(url, init);
};

describe('app setup', () => {
  const uses = (dependency: string) => writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { [dependency]: '1.0.0-alpha.11' } }));
  const sent = () => (fake.apps.get(appId) as { addresses: unknown[]; defaultReturn?: string | null });

  it("writes the app's issuer into .env and registers exactly the addresses the package's guide lists, from --url (TBP-1348)", async () => {
    uses('@nebulr-group/bridge-svelte');
    const envFile = join(project, '.env');
    writeFileSync(envFile, 'OTHER=kept\nPUBLIC_BRIDGE_ISSUER=https://old.example/identity-access/apps/x\n# a comment\n');
    const done = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'http://localhost:5173'], { fetch: guides });
    expect(done.errors).toEqual([]);
    expect(readFileSync(envFile, 'utf8')).toBe(`OTHER=kept\nPUBLIC_BRIDGE_ISSUER=${issuerOf(appId)}\n# a comment\n`);
    expect(done.data).toEqual({
      app: { id: appId, name: 'Demo' },
      issuer: issuerOf(appId),
      envFile,
      variable: 'PUBLIC_BRIDGE_ISSUER',
      framework: 'svelte',
      added: [
        { url: 'http://localhost:5173', use: 'browser-origin' },
        { url: 'http://localhost:5173/auth/callback', use: 'sign-in-return' },
        { url: 'http://localhost:5173/auth', use: 'email-links' },
      ],
      defaultReturn: 'http://localhost:5173/auth/callback',
    });
    expect(sent().addresses).toEqual([
      { url: 'http://localhost:5173', uses: ['browser-origin'] },
      { url: 'http://localhost:5173/auth/callback', uses: ['sign-in-return'] },
      { url: 'http://localhost:5173/auth', uses: ['email-links'] },
    ]);
    expect(sent().defaultReturn).toBe('http://localhost:5173/auth/callback');
    // The sign-in return it uses only when it renders on the server is a note, not registered.
    expect(done.infos.join('\n')).toContain('uses http://localhost:5173/auth/session/callback as its signInReturn address only needed when: server rendering; it was not registered.');
    // A second run changes nothing.
    const again = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'http://localhost:5173'], { fetch: guides });
    expect(again.data.added).toEqual([]);
    expect(again.infos.find((line) => !line.startsWith('bridge: '))).toMatch(/^Kept PUBLIC_BRIDGE_ISSUER=/);
    // With server rendering, its conditional sign-in return too.
    const rendering = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'http://localhost:5173', '--server-code', 'rendering'], { fetch: guides });
    expect(rendering.data.added).toEqual([{ url: 'http://localhost:5173/auth/session/callback', use: 'sign-in-return' }]);
  });

  it('a backend-only package (NestJS, Express) gets no addresses, and the issuer under the name it reads', async () => {
    for (const name of ['nestjs', 'express']) {
      uses(`@nebulr-group/bridge-${name}`);
      const envFile = join(project, `.env.${name}`);
      const done = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'http://localhost:3000'], { fetch: guides });
      expect(done.errors).toEqual([]);
      expect(done.data).toMatchObject({ framework: name, variable: 'BRIDGE_ISSUER', added: [] });
      expect(readFileSync(envFile, 'utf8')).toBe(`BRIDGE_ISSUER=${issuerOf(appId)}\n`);
      expect(done.infos.join('\n')).toContain(`@nebulr-group/bridge-${name} lists no app addresses (a backend-only package), so none were registered.`);
    }
    expect(sent().addresses).toEqual([]);
    expect(sent().defaultReturn ?? null).toBeNull();
    // --auth-path for a package with no email-links address would be unused: refused.
    const auth = await cli.run(['app', 'setup', '--dotenv', join(project, '.env'), '--url', 'http://localhost:3000', '--auth-path', '/auth'], { fetch: guides });
    expect(auth.error).toMatchObject({ code: 'invalid' });
    expect(sent().addresses).toEqual([]);
  });

  it('without a known package, or without --url, registers no addresses and says how to add them later', async () => {
    const envFile = join(project, '.env.local');
    const done = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'https://app.example.com', '--var', 'VITE_BRIDGE_ISSUER'], { fetch: guides });
    expect(done.errors).toEqual([]);
    expect(readFileSync(envFile, 'utf8')).toBe(`VITE_BRIDGE_ISSUER=${issuerOf(appId)}\n`);
    expect(done.data).toMatchObject({ framework: null, added: [] });
    expect(done.infos.join('\n')).toContain('no app addresses were registered: they come from the package\'s guide and are never guessed');
    expect(done.infos.join('\n')).toContain("`bridge doctor --url <your app's address>`");
    uses('@nebulr-group/bridge-svelte');
    const noUrl = await cli.run(['app', 'setup', '--dotenv', join(project, '.env')], { fetch: guides });
    expect(noUrl.data.added).toEqual([]);
    expect(noUrl.infos.join('\n')).toContain('Run this again with --url');
    // --auth-path moves the email-links page the guide names.
    const moved = await cli.run(['app', 'setup', '--dotenv', join(project, '.env'), '--url', 'https://app.example.com', '--auth-path', '/login/'], { fetch: guides });
    expect(moved.data.added).toContainEqual({ url: 'https://app.example.com/login', use: 'email-links' });
    expect(sent().addresses).toEqual(expect.arrayContaining([{ url: 'https://app.example.com', uses: ['browser-origin'] }]));
  });

  it('refuses an app whose issuer is on another Bridge than the one signed in to, and writes nothing', async () => {
    (fake.apps.get(appId) as Record<string, unknown>)['trust'] = { issuer: issuerOf(appId, 'https://other-bridge.example'), audience: BASE };
    const envFile = join(project, '.env');
    const done = await cli.run(['app', 'setup', '--dotenv', envFile]);
    expect(done.error).toMatchObject({ code: 'misconfigured' });
    expect(() => readFileSync(envFile, 'utf8')).toThrow();
    expect((fake.apps.get(appId) as { addresses: unknown[] }).addresses).toEqual([]);
  });

  it('refuses a dev address that is not an origin, and an app with no issuer', async () => {
    for (const url of ['http://example.com', 'https://app.example.com/path', 'ftp://app.example.com']) {
      expect((await cli.run(['app', 'setup', '--dotenv', join(project, '.env'), '--url', url], { fetch: guides })).error).toMatchObject({ code: 'invalid' });
    }
    (fake.apps.get(appId) as Record<string, unknown>)['trust'] = null;
    expect((await cli.run(['app', 'setup', '--dotenv', join(project, '.env')])).error).toMatchObject({ code: 'misconfigured' });
  });
});

describe('app setup on SvelteKit 3: src/env.ts declares the issuer and the app key (TBP-1288)', () => {
  const kit = (range: string, installed?: string) => {
    writeFileSync(join(project, 'package.json'), JSON.stringify({ devDependencies: { '@sveltejs/kit': range } }));
    if (installed !== undefined) {
      mkdirSync(join(project, 'node_modules', '@sveltejs', 'kit'), { recursive: true });
      writeFileSync(join(project, 'node_modules', '@sveltejs', 'kit', 'package.json'), JSON.stringify({ version: installed }));
    }
  };
  const setup = (...more: string[]) => cli.run(['app', 'setup', '--dotenv', join(project, '.env'), ...more]);

  it('writes src/env.ts when there is none, and says where the key goes', async () => {
    kit('^3.0.0');
    writeFileSync(join(project, 'tsconfig.json'), '{}');
    // A server endpoint: the app key is for it.
    mkdirSync(join(project, 'src', 'routes', 'api'), { recursive: true });
    writeFileSync(join(project, 'src', 'routes', 'api', '+server.ts'), 'export const GET = () => new Response();\n');
    const done = await setup();
    expect(done.errors).toEqual([]);
    const file = join(project, 'src', 'env.ts');
    const text = readFileSync(file, 'utf8');
    expect(text).toContain("import { defineEnvVars } from '@sveltejs/kit/env';");
    expect(text).toContain('PUBLIC_BRIDGE_ISSUER: { public: true },');
    // Optional, so a build without the secret works; bridge-svelte refuses to start without it.
    expect(text).toContain('BRIDGE_APP_KEY: { schema: (value) => value },');
    expect(done.data.envDeclarations).toEqual({ file, status: 'created', added: ['PUBLIC_BRIDGE_ISSUER', 'BRIDGE_APP_KEY'] });
    expect(done.infos.some((line) => line.includes('bridge key create'))).toBe(true);
    // The key's value is never written anywhere.
    expect(readFileSync(join(project, '.env'), 'utf8')).not.toContain('BRIDGE_APP_KEY');
    // A second run keeps the file as it is.
    const again = await setup();
    expect(again.data.envDeclarations).toEqual({ file, status: 'kept', added: [] });
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('adds only what an existing env.ts lacks, keeping the rest, with the --var name', async () => {
    kit('^2.0.0', '3.5.2');
    mkdirSync(join(project, 'src'));
    const file = join(project, 'src', 'env.ts');
    const before = "import { defineEnvVars } from '@sveltejs/kit/env';\n\nexport const variables = defineEnvVars({\n\tDATABASE_URL: {},\n\t'BRIDGE_APP_KEY': { schema: (v) => v }\n});\n";
    writeFileSync(file, before);
    const done = await setup('--var', 'PUBLIC_ISSUER');
    expect(done.errors).toEqual([]);
    expect(readFileSync(file, 'utf8')).toBe(before.replace('defineEnvVars({\n', 'defineEnvVars({\n\tPUBLIC_ISSUER: { public: true },\n'));
    expect(done.data.envDeclarations).toEqual({ file, status: 'updated', added: ['PUBLIC_ISSUER'] });
  });

  it('writes src/env.js in a JavaScript project, and leaves a file it cannot read alone', async () => {
    kit('3.1.0');
    expect((await setup('--server-code', 'endpoints')).data.envDeclarations.file).toBe(join(project, 'src', 'env.js'));
    rmSync(join(project, 'src', 'env.js'));
    const odd = "import { defineEnvVars } from '@sveltejs/kit/env';\nimport { vars } from './vars';\nexport const variables = defineEnvVars(vars);\n";
    writeFileSync(join(project, 'src', 'env.js'), odd);
    const done = await setup('--server-code', 'endpoints');
    expect(done.data.envDeclarations.status).toBe('manual');
    expect(readFileSync(join(project, 'src', 'env.js'), 'utf8')).toBe(odd);
    expect(done.infos.some((line) => line.includes('BRIDGE_APP_KEY: { schema: (value) => value }'))).toBe(true);
  });

  const withGuides = (...more: string[]) => cli.run(['app', 'setup', '--dotenv', join(project, '.env'), ...more], { fetch: guides });

  it("declares only the settings bridge-svelte's about.json lists for the setup: a browser-only app gets no server secret (TBP-1348)", async () => {
    kit('^3.0.0');
    writeFileSync(join(project, 'tsconfig.json'), '{}');
    mkdirSync(join(project, 'src', 'routes'), { recursive: true });
    writeFileSync(join(project, 'src', 'routes', '+page.svelte'), '<h1>Hi</h1>\n');
    const file = join(project, 'src', 'env.ts');
    const browser = await withGuides();
    expect(browser.errors).toEqual([]);
    expect(browser.data.envDeclarations).toEqual({ file, status: 'created', added: ['PUBLIC_BRIDGE_ISSUER'] });
    expect(browser.data.serverUses).toEqual([]);
    expect(readFileSync(file, 'utf8')).not.toContain('BRIDGE_APP_KEY');
    expect(browser.infos.some((line) => line.includes('bridge key create'))).toBe(false);
    expect(browser.infos.some((line) => line.includes('BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET were not declared'))).toBe(true);
    // Server rendering, found from its files: the key and the session secret, as about.json's `when` says.
    writeFileSync(join(project, 'src', 'hooks.server.ts'), 'export const handle = ({ event, resolve }) => resolve(event);\n');
    const rendering = await withGuides();
    expect(rendering.data.envDeclarations).toEqual({ file, status: 'updated', added: ['BRIDGE_APP_KEY', 'BRIDGE_SESSION_SECRET'] });
    expect(rendering.data.serverUses).toEqual(['server-rendering']);
    expect(rendering.infos.some((line) => line.includes('bridge key create'))).toBe(true);
  });

  it('--server-code says what runs on the server instead of the files; endpoints get the key but no session secret', async () => {
    kit('^3.0.0');
    writeFileSync(join(project, 'tsconfig.json'), '{}');
    const endpoints = await withGuides('--server-code', 'endpoints');
    expect(endpoints.data.envDeclarations.added).toEqual(['PUBLIC_BRIDGE_ISSUER', 'BRIDGE_APP_KEY']);
    rmSync(join(project, 'src', 'env.ts'));
    mkdirSync(join(project, 'src', 'routes'), { recursive: true });
    writeFileSync(join(project, 'src', 'routes', '+page.server.ts'), 'export const load = () => ({});\n');
    const none = await withGuides('--server-code', 'none');
    expect(none.data.envDeclarations.added).toEqual(['PUBLIC_BRIDGE_ISSUER']);
    expect((await withGuides('--server-code', 'edge')).error).toMatchObject({ code: 'invalid' });
  });

  it('does nothing on SvelteKit 2 or outside SvelteKit', async () => {
    const outside = await setup();
    expect(outside.data.envDeclarations).toBeUndefined();
    kit('^2.20.0');
    const two = await setup();
    expect(two.errors).toEqual([]);
    expect(two.data.envDeclarations).toBeUndefined();
    expect(existsSync(join(project, 'src'))).toBe(false);
  });
});

describe('svelteKitMajor and withDeclarations', () => {
  it('reads the installed SvelteKit first, else the range', async () => {
    expect(await svelteKitMajor(project)).toBeNull();
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { '@sveltejs/kit': '~3.2.0' } }));
    expect(await svelteKitMajor(project)).toBe(3);
    writeFileSync(join(project, 'package.json'), JSON.stringify({ devDependencies: { '@sveltejs/kit': '>=2.5.0' } }));
    expect(await svelteKitMajor(project)).toBe(2);
  });

  it('finds what a SvelteKit project runs on the server from its files', async () => {
    expect(await serverUsesOf(project)).toEqual([]);
    mkdirSync(join(project, 'src', 'routes', 'api'), { recursive: true });
    writeFileSync(join(project, 'src', 'routes', '+page.svelte'), '');
    expect(await serverUsesOf(project)).toEqual([]);
    writeFileSync(join(project, 'src', 'routes', 'api', '+server.js'), '');
    expect(await serverUsesOf(project)).toEqual(['server-endpoints']);
    writeFileSync(join(project, 'src', 'routes', '+layout.server.ts'), '');
    expect(await serverUsesOf(project)).toEqual(['server-endpoints', 'server-rendering']);
    // SSR decides the session, not the server files (TBP-1363): ssr = false, or no pages, runs none.
    writeFileSync(join(project, 'src', 'routes', '+layout.ts'), 'export const ssr = false;\n');
    expect(await serverUsesOf(project)).toEqual(['server-endpoints']);
    rmSync(join(project, 'src', 'routes', '+layout.ts'));
    rmSync(join(project, 'src', 'routes', '+page.svelte'));
    expect(await serverUsesOf(project)).toEqual(['server-endpoints']);
  });

  it('indents like the file and never adds a name twice', () => {
    const decl: [string, string][] = [['A', '{ public: true }'], ['B', '{}']];
    expect(withDeclarations('defineEnvVars({\n    X: {},\n})', decl)).toEqual({ text: 'defineEnvVars({\n    A: { public: true },\n    B: {},\n    X: {},\n})', added: ['A', 'B'] });
    expect(withDeclarations('defineEnvVars({ "A": {}, B: {} })', decl)).toEqual({ text: 'defineEnvVars({ "A": {}, B: {} })', added: [] });
    expect(withDeclarations('defineEnvVars({ AB: {} })', decl)?.added).toEqual(['A', 'B']);
    expect(withDeclarations('export const variables = {}', decl)).toBeNull();
  });
});

describe('withEnvValue', () => {
  it('replaces the first line that sets the name, drops later ones, keeps the rest, and appends when missing', () => {
    expect(withEnvValue('', 'A', '1')).toBe('A=1\n');
    expect(withEnvValue('B=2', 'A', '1')).toBe('B=2\nA=1\n');
    expect(withEnvValue('export A=0\r\nB=2\nA=9\n', 'A', '1')).toBe('A=1\nB=2\n');
    expect(withEnvValue('AB=2\n', 'A', '1')).toBe('AB=2\nA=1\n');
    expect(() => withEnvValue('', 'A B', '1')).toThrow();
  });
});
