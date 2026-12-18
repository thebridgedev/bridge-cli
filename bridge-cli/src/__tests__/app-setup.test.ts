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

describe('app setup', () => {
  it('writes the app\'s issuer into .env and adds the dev address as a browser origin and email-links page', async () => {
    const envFile = join(project, '.env');
    writeFileSync(envFile, 'OTHER=kept\nPUBLIC_BRIDGE_ISSUER=https://old.example/identity-access/apps/x\n# a comment\n');
    const done = await cli.run(['app', 'setup', '--dotenv', envFile]);
    expect(done.errors).toEqual([]);
    expect(readFileSync(envFile, 'utf8')).toBe(`OTHER=kept\nPUBLIC_BRIDGE_ISSUER=${issuerOf(appId)}\n# a comment\n`);
    expect(done.data).toEqual({
      app: { id: appId, name: 'Demo' },
      issuer: issuerOf(appId),
      envFile,
      variable: 'PUBLIC_BRIDGE_ISSUER',
      added: [
        { url: 'http://localhost:5173', use: 'browser-origin' },
        { url: 'http://localhost:5173/auth', use: 'email-links' },
      ],
    });
    expect((fake.apps.get(appId) as { addresses: unknown[] }).addresses).toEqual([
      { url: 'http://localhost:5173', uses: ['browser-origin'] },
      { url: 'http://localhost:5173/auth', uses: ['email-links'] },
    ]);
    // A second run changes nothing.
    const again = await cli.run(['app', 'setup', '--dotenv', envFile]);
    expect(again.data.added).toEqual([]);
    expect(again.infos.find((line) => !line.startsWith('bridge: '))).toMatch(/^Kept PUBLIC_BRIDGE_ISSUER=/);
  });

  it('makes the .env file when there is none, with another address, page and variable', async () => {
    const envFile = join(project, '.env.local');
    const done = await cli.run(['app', 'setup', '--dotenv', envFile, '--url', 'https://app.example.com', '--auth-path', '/login/', '--var', 'VITE_BRIDGE_ISSUER']);
    expect(done.errors).toEqual([]);
    expect(readFileSync(envFile, 'utf8')).toBe(`VITE_BRIDGE_ISSUER=${issuerOf(appId)}\n`);
    expect(done.data.added).toEqual([
      { url: 'https://app.example.com', use: 'browser-origin' },
      { url: 'https://app.example.com/login', use: 'email-links' },
    ]);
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
      expect((await cli.run(['app', 'setup', '--dotenv', join(project, '.env'), '--url', url])).error).toMatchObject({ code: 'invalid' });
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
    addresses: {},
    topics: ['integration'],
  };
  const guides = async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.startsWith('https://registry.npmjs.org/')) return new Response(JSON.stringify({ alpha: '1.0.0-alpha.17' }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/guides/v1/bridge-svelte/about.json')) return new Response(JSON.stringify(SVELTE_ABOUT), { status: 200, headers: { 'content-type': 'text/plain' } });
    if (url.startsWith('https://raw.githubusercontent.com/')) return new Response('404: Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
    return fake.fetch(url, init);
  };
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
