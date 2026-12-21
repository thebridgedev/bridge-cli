/**
 * `bridge key code` and `bridge key save` (TBP-1350): an assistant or a developer gets a one-time code and the exact
 * command, and the command swaps the code for an app key and writes it into the project's env file. The key never
 * appears in anything the CLI prints, and every refusal comes before the code is spent.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_CODE_INSTRUCTION } from '../api/keys';
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
let project: string;

const redeems = () => fake.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/key-codes/redeem'));
const madeKeys = () => [...fake.keys.values()].filter((each) => each.app === appId);
/** The key Bridge made from a code, whole, and its secret part alone. */
const savedKey = () => {
  const made = madeKeys().at(-1);
  if (made === undefined) throw new Error('no key made');
  return { key: `bk.${appId}.${made.id}.${made.secret}`, secret: made.secret, made };
};
const git = (...args: string[]) => execFileSync('git', args, { cwd: project, stdio: 'ignore' });
const envOf = (file: string) => readFileSync(join(project, file), 'utf8');
const modeOf = (file: string) => statSync(join(project, file)).mode & 0o777;

async function code(): Promise<string> {
  const issued = await cli.run(['key', 'code']);
  expect(issued.errors).toEqual([]);
  return issued.data.code as string;
}
const save = (given: string, ...extra: string[]) => cli.run(['key', 'save', '--code', given, '--dir', project, ...extra]);

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  await cli.run(['app', 'use', appId]);
  project = mkdtempSync(join(tmpdir(), 'bridge-key-save-'));
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  rmSync(project, { recursive: true, force: true });
  cli.cleanup();
});

describe('bridge key code', () => {
  it('gives the code, its expiry, the exact command and what to do, the same as the MCP tool, and makes no key', async () => {
    const issued = await cli.run(['key', 'code', '--name', 'my-app dev server']);
    expect(issued.errors).toEqual([]);
    expect(Object.keys(issued.data).sort()).toEqual(['code', 'command', 'expiresInSeconds', 'instruction']);
    expect(issued.data.code).toMatch(new RegExp(`^bkc\\.${appId}\\.[A-Za-z0-9_-]{43}$`));
    expect(issued.data.expiresInSeconds).toBe(300);
    expect(issued.data.command).toBe(`npx @nebulr-group/bridge-cli@1.0.0-alpha.16 key save --code ${issued.data.code} --server https://bridge.test`);
    expect(issued.data.instruction).toBe(KEY_CODE_INSTRUCTION);
    expect(fake.requests.filter((r) => r.path.endsWith('/key-codes')).map((r) => r.body)).toEqual([{ name: 'my-app dev server' }]);
    expect(fake.keyMints()).toEqual([]);
    expect(madeKeys()).toEqual([]);
    expect(issued.output).not.toMatch(/bk\.[^."]+\.[^."]+\.[A-Za-z0-9_-]+/);
  });

  it('asks for a recent sign-in and makes no code without one', async () => {
    fake.advance(301_000);
    const stale = await cli.run(['key', 'code']);
    expect(stale.exitCode).not.toBe(0);
    expect(stale.error?.['code']).toBe('reauthenticate');
    expect(fake.keyCodes.size).toBe(0);
  });
});

describe('bridge key save', () => {
  it('writes the key to .env.local on Next.js, 0600, keeps the other lines, adds the file to .gitignore, and prints only "saved"', async () => {
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { next: '16.0.0', '@nebulr-group/bridge-nextjs': '1.0.0-alpha.3' } }));
    writeFileSync(join(project, '.env.local'), 'NEXT_PUBLIC_BRIDGE_ISSUER=https://bridge.test/identity-access/apps/x\n', { mode: 0o644 });
    git('init', '-q');
    const done = await save(await code());
    expect(done.errors).toEqual([]);
    expect(done.texts).toEqual(['saved']);
    expect(done.results).toEqual([]);
    expect(done.infos).toEqual(['Added .env.local to .gitignore.']);
    const { key, secret, made } = savedKey();
    expect(made.privileges).toEqual(['billing.usage:write', 'flags.discoveries:write', 'billing:read']);
    expect(envOf('.env.local')).toBe(`NEXT_PUBLIC_BRIDGE_ISSUER=https://bridge.test/identity-access/apps/x\nBRIDGE_APP_KEY=${key}\n`);
    expect(modeOf('.env.local')).toBe(0o600);
    expect(readFileSync(join(project, '.gitignore'), 'utf8')).toContain('/.env.local\n');
    expect(execFileSync('git', ['check-ignore', '.env.local'], { cwd: project, encoding: 'utf8' }).trim()).toBe('.env.local');
    expect(done.output).not.toContain(secret);
    // No banner, no credential: the redeem call carries the code alone.
    expect(redeems()).toHaveLength(1);
    expect(redeems()[0]?.headers['authorization']).toBeUndefined();
    expect(redeems()[0]?.headers['x-api-key']).toBeUndefined();
  });

  it('writes .env on SvelteKit, NestJS and Express, makes it when there is none, and says nothing about .gitignore when git already ignores it', async () => {
    git('init', '-q');
    for (const dependency of ['@sveltejs/kit', '@nestjs/core', 'express']) {
      rmSync(join(project, '.env'), { force: true });
      writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { [dependency]: '1.0.0' } }));
      writeFileSync(join(project, '.gitignore'), '.env*\n!.env.example\n');
      const done = await save(await code());
      expect({ dependency, errors: done.errors, texts: done.texts, infos: done.infos }).toEqual({ dependency, errors: [], texts: ['saved'], infos: [] });
      expect(envOf('.env')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
      expect(modeOf('.env')).toBe(0o600);
      expect(readFileSync(join(project, '.gitignore'), 'utf8')).toBe('.env*\n!.env.example\n');
    }
  });

  it('refuses a file git tracks, before the code is spent: no key is made and the code still works', async () => {
    writeFileSync(join(project, 'package.json'), '{}');
    writeFileSync(join(project, '.env'), 'PORT=3000\n');
    git('init', '-q');
    git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'add', '.env');
    const given = await code();
    const refused = await save(given);
    expect(refused.error).toMatchObject({ code: 'forbidden' });
    expect(String(refused.error?.['message'])).toContain('git tracks .env');
    expect(redeems()).toEqual([]);
    expect(madeKeys()).toEqual([]);
    expect(envOf('.env')).toBe('PORT=3000\n');
    // Saved to a file git does not track instead, with the same code.
    const done = await save(given, '--file', '.env.development.local');
    expect(done.errors).toEqual([]);
    expect(envOf('.env.development.local')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
  });

  it('never replaces a different key without --replace; with it, only that line changes', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    writeFileSync(join(project, '.env'), 'PORT=3000\nBRIDGE_APP_KEY="bk.other.key-1.abc"\nLOG=debug\n', { mode: 0o600 });
    const given = await code();
    const refused = await save(given);
    expect(refused.error).toMatchObject({ code: 'conflict' });
    expect(refused.error?.['hint']).toContain('--replace');
    expect(redeems()).toEqual([]);
    expect(envOf('.env')).toBe('PORT=3000\nBRIDGE_APP_KEY="bk.other.key-1.abc"\nLOG=debug\n');
    const done = await save(given, '--replace');
    expect(done.errors).toEqual([]);
    expect(done.texts).toEqual(['saved']);
    expect(envOf('.env')).toBe(`PORT=3000\nBRIDGE_APP_KEY=${savedKey().key}\nLOG=debug\n`);
    expect(modeOf('.env')).toBe(0o600);
  });

  it('an empty BRIDGE_APP_KEY= line is filled without --replace', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    writeFileSync(join(project, '.env'), 'BRIDGE_APP_KEY=\n');
    const done = await save(await code());
    expect(done.errors).toEqual([]);
    expect(envOf('.env')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
  });

  it('a code works once: a second save is refused, revokes the key the first made, and prints no key', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    const given = await code();
    expect((await save(given)).errors).toEqual([]);
    const { secret, made } = savedKey();
    const again = await save(given, '--replace');
    expect(again.error).toMatchObject({ code: 'invalid' });
    expect(made.revoked).toBe(true);
    expect(madeKeys()).toHaveLength(1);
    expect(again.output).not.toContain(secret);
    expect(envOf('.env')).toContain(secret);
  });

  it('an expired, unknown or malformed code is refused with no detail and nothing is written', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    const given = await code();
    fake.advance(300_000);
    const expired = await save(given);
    expect(expired.error).toMatchObject({ code: 'invalid' });
    const unknown = await save(`bkc.${appId}.${'a'.repeat(43)}`);
    expect(unknown.error).toMatchObject({ code: 'invalid' });
    const malformed = await save('not-a-code');
    expect(malformed.error).toMatchObject({ code: 'invalid' });
    expect(redeems()).toHaveLength(2);
    expect(madeKeys()).toEqual([]);
    expect(() => statSync(join(project, '.env'))).toThrow();
  });

  it('an unknown option is refused with the options there are in the error itself, before the code is spent (TBP-1348)', async () => {
    const given = await code();
    const guessed = await save(given, '--dotenv', '.env');
    expect(guessed.exitCode).not.toBe(0);
    const line = guessed.infos.find((each) => each.includes("unknown option '--dotenv'")) ?? '';
    expect(line).toContain('save takes: --code <code>, --file <path>, --replace, --dir <path>.');
    expect(redeems()).toEqual([]);
    expect(madeKeys()).toEqual([]);
  });

  it('prints nothing more with --verbose or a debug environment: --verbose is refused before the code is spent', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    const given = await code();
    const verbose = await save(given, '--verbose');
    expect(verbose.exitCode).not.toBe(0);
    expect(redeems()).toEqual([]);
    const debug = await cli.run(['key', 'save', '--code', given, '--dir', project], { env: { DEBUG: '*', BRIDGE_DEBUG: '1', NODE_DEBUG: 'http' } });
    expect(debug.errors).toEqual([]);
    expect(debug.texts).toEqual(['saved']);
    expect(debug.infos).toEqual([]);
    expect(debug.output).not.toContain(savedKey().secret);
  });

  it('runs the command Bridge gave, with its --server, from the project folder', async () => {
    writeFileSync(join(project, '.gitignore'), '.env\n');
    const issued = await cli.run(['key', 'code']);
    const args = (issued.data.command as string).split(' ').slice(2);
    expect(args.slice(0, 2)).toEqual(['key', 'save']);
    const done = await cli.run([...args, '--dir', project], { env: { BRIDGE_ISSUER: '' } });
    expect(done.errors).toEqual([]);
    expect(done.texts).toEqual(['saved']);
    expect(envOf('.env')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
  });

  it('refuses a file outside the project, or a symlink, before the code is spent', async () => {
    const given = await code();
    const outside = await save(given, '--file', '../elsewhere.env');
    expect(outside.error).toMatchObject({ code: 'invalid' });
    mkdirSync(join(project, 'real'));
    writeFileSync(join(project, 'real', 'env'), '');
    symlinkSync(join(project, 'real', 'env'), join(project, '.env'));
    const linked = await save(given);
    expect(linked.error).toMatchObject({ code: 'misconfigured' });
    expect(redeems()).toEqual([]);
    expect(readFileSync(join(project, 'real', 'env'), 'utf8')).toBe('');
  });
});

describe('bridge key create writes the key to the project (TBP-1363)', () => {
  const create = (...extra: string[]) => cli.run(['key', 'create', '--name', 'API server', '--dir', project, ...extra]);
  const keyRequests = () => fake.requests.filter((r) => r.method === 'POST' && r.path.endsWith(`/apps/${appId}/keys`));

  it('writes BRIDGE_APP_KEY to .env on SvelteKit, 0600, keeps the other lines, adds .gitignore, and never prints the key', async () => {
    git('init', '-q');
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { '@nebulr-group/bridge-svelte': '1.0.0-alpha.48' } }));
    writeFileSync(join(project, '.env'), 'PUBLIC_BRIDGE_ISSUER=https://bridge.test/identity-access/apps/x\n', { mode: 0o644 });
    const done = await create();
    expect(done.errors).toEqual([]);
    const { key } = savedKey();
    expect(envOf('.env')).toBe(`PUBLIC_BRIDGE_ISSUER=https://bridge.test/identity-access/apps/x\nBRIDGE_APP_KEY=${key}\n`);
    expect(modeOf('.env')).toBe(0o600);
    expect(execFileSync('git', ['check-ignore', '.env'], { cwd: project, encoding: 'utf8' }).trim()).toBe('.env');
    expect(done.data).toMatchObject({ name: 'API server', envFile: '.env', variable: 'BRIDGE_APP_KEY' });
    expect(done.data.key).toBeUndefined();
    expect(done.infos).toContain('Added .env to .gitignore.');
    expect(done.infos.some((line) => line.startsWith('Wrote the key to .env as BRIDGE_APP_KEY'))).toBe(true);
    expect(done.output).not.toContain(savedKey().secret);
  });

  it('refuses a file that already has a key before any key is made; --replace replaces it', async () => {
    writeFileSync(join(project, '.env'), 'BRIDGE_APP_KEY=bk.old.k.s\n');
    const refused = await create();
    expect(refused.error).toMatchObject({ code: 'conflict' });
    expect(String(refused.error?.['message'])).toContain('No key was made');
    expect(keyRequests()).toEqual([]);
    expect(envOf('.env')).toBe('BRIDGE_APP_KEY=bk.old.k.s\n');
    const replaced = await create('--replace');
    expect(replaced.errors).toEqual([]);
    expect(envOf('.env')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
  });

  it('refuses a file git tracks before any key is made', async () => {
    writeFileSync(join(project, '.env'), 'OTHER=1\n');
    git('init', '-q');
    git('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'add', '.env');
    const refused = await create();
    expect(refused.error).toMatchObject({ code: 'forbidden' });
    expect(String(refused.error?.['message'])).toContain('git tracks .env');
    expect(String(refused.error?.['message'])).toContain('No key was made');
    expect(keyRequests()).toEqual([]);
  });

  it('writes .env.local on Next.js, or the --file given', async () => {
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { next: '16.0.0' } }));
    expect((await create()).data.envFile).toBe('.env.local');
    expect(envOf('.env.local')).toBe(`BRIDGE_APP_KEY=${savedKey().key}\n`);
    expect((await create('--file', '.env.production.local')).data.envFile).toBe('.env.production.local');
  });

  it('writes BRIDGE_SESSION_SECRET too when SvelteKit builds pages on the server, never shown, never replaced; --session and --no-session decide', async () => {
    writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { '@sveltejs/kit': '^2.0.0', '@nebulr-group/bridge-svelte': '1.0.0-alpha.48' } }));
    const routes = join(project, 'src', 'routes');
    mkdirSync(join(routes, 'api', 'items'), { recursive: true });
    writeFileSync(join(routes, '+page.svelte'), '<h1>Home</h1>\n');
    // A fresh starter (pages only) is not decided: no secret until the server session's files are there.
    expect((await create('--no-file')).errors).toEqual([]);
    writeFileSync(join(project, 'src', 'hooks.server.ts'), 'export const handle = undefined;\n');
    const done = await create();
    expect(done.errors).toEqual([]);
    const written = /^BRIDGE_SESSION_SECRET=([A-Za-z0-9_-]{43})$/m.exec(envOf('.env'));
    expect(written).not.toBeNull();
    expect(done.output).not.toContain(written?.[1]);
    expect(done.data).toMatchObject({ sessionSecret: 'written', variable: 'BRIDGE_APP_KEY' });
    // A second key keeps the secret: replacing it would sign everyone out.
    const again = await create('--replace');
    expect(again.errors).toEqual([]);
    expect(envOf('.env')).toContain(`BRIDGE_SESSION_SECRET=${written?.[1]}`);
    expect(again.data).toMatchObject({ sessionSecret: 'kept' });
    // --no-session: none.
    writeFileSync(join(project, '.env'), '');
    expect((await create('--no-session')).errors).toEqual([]);
    expect(envOf('.env')).not.toContain('BRIDGE_SESSION_SECRET');
    // SSR off with its own +server routes: no session, whatever server files there are.
    writeFileSync(join(routes, '+layout.ts'), 'export const ssr = false;\n');
    writeFileSync(join(routes, 'api', 'items', '+server.ts'), 'export const GET = () => new Response();\n');
    writeFileSync(join(project, '.env'), '');
    expect((await create()).errors).toEqual([]);
    expect(envOf('.env')).not.toContain('BRIDGE_SESSION_SECRET');
    // adapter-static: SSR off too.
    rmSync(join(routes, '+layout.ts'));
    writeFileSync(join(project, 'svelte.config.js'), "import adapter from '@sveltejs/adapter-static';\nexport default { kit: { adapter: adapter() } };\n");
    writeFileSync(join(project, '.env'), '');
    expect((await create()).errors).toEqual([]);
    expect(envOf('.env')).not.toContain('BRIDGE_SESSION_SECRET');
    // An API only (no pages): no session, though hooks.server is there.
    rmSync(join(project, 'svelte.config.js'));
    rmSync(join(routes, '+page.svelte'));
    writeFileSync(join(project, '.env'), '');
    expect((await create()).errors).toEqual([]);
    expect(envOf('.env')).not.toContain('BRIDGE_SESSION_SECRET');
    // --session: one in any project; with --no-file refused before a key is made.
    writeFileSync(join(project, '.env'), '');
    expect((await create('--session')).errors).toEqual([]);
    expect(envOf('.env')).toMatch(/^BRIDGE_SESSION_SECRET=[A-Za-z0-9_-]{43}$/m);
    const before = keyRequests().length;
    const refused = await create('--session', '--no-file');
    expect(refused.error).toMatchObject({ code: 'invalid' });
    expect(keyRequests().length).toBe(before);
  });

  it('--no-file shows the key once and writes nothing', async () => {
    const shown = await create('--no-file');
    expect(shown.errors).toEqual([]);
    expect(shown.data.key).toBe(savedKey().key);
    expect(shown.infos.join('\n')).toContain('shown this once');
    expect(() => statSync(join(project, '.env'))).toThrow();
  });
});
