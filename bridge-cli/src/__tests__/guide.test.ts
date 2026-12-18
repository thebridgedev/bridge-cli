/**
 * The integration guides are read from Bridge's public repositories, the way the assistant reads them. CLI 1.0 reads the
 * 1.0 line (`v1`) and never the 0.x text on `main` (TBP-356).
 */
import { createFakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';
import { parseAbout } from '../core/guide-lines';

const FILES: Record<string, string> = {
  'bridge-cli/guides/v1/prompts/auth-master-integration-prompt.md': '# Master',
  'bridge-cli/guides/v1/prompts/decisions/payments.md': '# Decide payments',
  'bridge-cli/guides/v1/prompts/billing/master.md': '# Billing master',
  'bridge-cli/guides/v1/prompts/flags/master.md': '# Flags master',
  'bridge-cli/guides/v1/prompts/mechanisms.md': '# Mechanisms',
  'bridge-cli/guides/v1/prompts/guide-coverage.json': JSON.stringify({ frameworks: { svelte: ['sdk-auth', 'billing'] } }),
  'bridge-cli/guides/v1/bridge-svelte/mcp/billing-prompt.md': '# Svelte billing',
  'bridge-cli/guides/v1/bridge-svelte/mcp/sdk-auth-prompt.md': '# Svelte auth',
  'bridge-cli/guides/v1/bridge-svelte/mcp/branding-prompt.md': '# Svelte look',
  'bridge-cli/guides/v1/bridge-nestjs/mcp/auth-prompt.md': '# Nest auth',
  'bridge-cli/guides/v1/bridge-nestjs/mcp/feature-flags-prompt.md': '# Nest flags',
  'bridge-cli/guides/v1/auth-core/mcp/integration-prompt.md': '# Core integration',
  'bridge-cli/guides/v1/auth-core/mcp/server-prompt.md': '# Core server',
  // The 0.x line: never read by CLI 1.0, even where v1 has no such file.
  'bridge-cli/main/bridge-cli/prompts/decisions/login.md': '# 0.x login',
  'bridge-svelte/main/mcp/team-prompt.md': '# 0.x Svelte team',
  'bridge-react/main/mcp/integration-prompt.md': '# 0.x React',
  'bridge-svelte/main/mcp/integration-prompt.md': '# 0.x Svelte',
  // The 1.0 line of Next.js: its about.json says the topics it has and the version a topic needs (TBP-1348).
  'bridge-cli/guides/v1/bridge-nextjs/about.json': JSON.stringify({ package: '@nebulr-group/bridge-nextjs', line: 1, tag: 'alpha', settings: [], addresses: {}, topics: ['integration', 'auth', 'feature-flags'], minVersion: { 'feature-flags': '1.0.0-alpha.4' } }),
  'bridge-cli/guides/v1/bridge-nextjs/mcp/integration-prompt.md': '# Next integration',
  'bridge-cli/guides/v1/bridge-nextjs/mcp/feature-flags-prompt.md': '# Next flags',
  'bridge-cli/guides/v1/bridge-nextjs/mcp/team-prompt.md': '# Next team, not listed in about.json',
  // Angular's about.json (bridge-cli#76) names its sign-in guide sdk-auth, and has fields the CLI does not read.
  'bridge-cli/guides/v1/bridge-angular/about.json': JSON.stringify({ package: '@nebulr-group/bridge-angular', line: 1, tag: 'alpha', settings: [{ name: 'bridgeIssuer', file: 'src/environments/environment.ts', where: 'browser', secret: false, value: 'issuer' }], addresses: { defaultReturn: '{appUrl}/auth/callback' }, topics: ['integration', 'sdk-auth'], future: true }),
  'bridge-cli/guides/v1/bridge-angular/mcp/sdk-auth-prompt.md': '# Angular auth',
};
const requested: string[] = [];
/** Every URL read, the npm registry and about.json files too. */
const everything: string[] = [];
const REGISTRY = 'https://registry.npmjs.org/-/package/';
/** npm's dist-tags as the fake registry answers them; a package not here is unknown. */
const TAGS: Record<string, Record<string, string>> = {
  '@nebulr-group/bridge-svelte': { latest: '0.9.5', alpha: '1.0.0-alpha.17' },
  '@nebulr-group/bridge-nestjs': { alpha: '1.0.0-alpha.11' },
  '@nebulr-group/bridge-nextjs': { latest: '0.9.1', alpha: '1.0.0-alpha.4' },
  '@nebulr-group/bridge-auth-core': { alpha: '1.0.0-alpha.30' },
  '@nebulr-group/bridge-angular': { alpha: '1.0.0-alpha.3' },
};
const serve = (base: string) => async (url: string): Promise<Response> => {
  everything.push(url);
  if (url.startsWith(REGISTRY)) {
    const tags = TAGS[url.slice(REGISTRY.length).replace(/\/dist-tags$/, '')];
    return tags === undefined ? new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } }) : new Response(JSON.stringify(tags), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (!url.endsWith('/about.json')) requested.push(url);
  const body = url.startsWith(`${base}/`) ? FILES[url.slice(base.length + 1)] : undefined;
  return body === undefined ? new Response('404: Not Found', { status: 404, headers: { 'content-type': 'text/plain' } }) : new Response(body, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
const fetchGuides = serve('https://raw.githubusercontent.com/thebridgedev');

const fake = createFakeBridge();
const cli = createCli(fake);
afterAll(() => cli.cleanup());
beforeEach(() => {
  requested.length = 0;
  everything.length = 0;
});

describe('bridge guide', () => {
  it('prints the master prompt with no arguments, and the guides by name, as markdown or a JSON envelope', async () => {
    expect((await cli.run(['guide'], { fetch: fetchGuides })).texts).toEqual(['# Master']);
    expect((await cli.run(['guide', 'mechanisms'], { fetch: fetchGuides })).texts).toEqual(['# Mechanisms']);
    expect((await cli.run(['guide', 'billing'], { fetch: fetchGuides })).texts).toEqual(['# Billing master']);
    expect((await cli.run(['guide', 'flags'], { fetch: fetchGuides })).texts).toEqual(['# Flags master']);
    expect((await cli.run(['guide', 'billing', '--framework', 'svelte'], { fetch: fetchGuides })).texts).toEqual(['# Svelte billing']);
    expect((await cli.run(['guide', 'svelte', 'auth'], { fetch: fetchGuides })).texts).toEqual(['# Svelte auth']);
    expect((await cli.run(['guide', 'svelte', 'branding'], { fetch: fetchGuides })).texts).toEqual(['# Svelte look']);
    expect((await cli.run(['guide', 'mechanisms', '--json'], { fetch: fetchGuides })).data).toEqual({ topic: 'mechanisms', markdown: '# Mechanisms' });
  });

  it('takes a framework and a topic in either order, with the MCP topic names and their aliases, or as flags (TBP-1348)', async () => {
    const texts = async (...args: string[]) => (await cli.run(['guide', ...args], { fetch: fetchGuides })).texts;
    expect(await texts('nestjs', 'auth')).toEqual(['# Nest auth']);
    expect(await texts('auth', 'nestjs')).toEqual(['# Nest auth']);
    expect(await texts('nestjs', 'flags')).toEqual(['# Nest flags']);
    expect(await texts('nestjs', 'feature-flags')).toEqual(['# Nest flags']);
    expect(await texts('feature-flags', 'nestjs')).toEqual(['# Nest flags']);
    expect(await texts('flags', 'nestjs')).toEqual(['# Nest flags']);
    expect(await texts('billing', 'svelte')).toEqual(['# Svelte billing']);
    expect(await texts('nestjs', '--topic', 'auth')).toEqual(['# Nest auth']);
    expect(await texts('--framework', 'nestjs', '--topic', 'auth')).toEqual(['# Nest auth']);
    expect(await texts('--topic', 'auth', 'nestjs')).toEqual(['# Nest auth']);
    expect(await texts('flags', '--framework', 'nestjs')).toEqual(['# Nest flags']);
    expect(await texts('nextjs', 'integration', '--installed', '1.0.0-alpha.4')).toEqual(['# Next integration']);
    // A framework-agnostic topic ignores the framework, as the MCP server does.
    expect(await texts('nestjs', 'mechanisms')).toEqual(['# Mechanisms']);
    expect(await texts('flags-master')).toEqual(['# Flags master']);
    expect((await cli.run(['guide', 'auth', 'nestjs', '--json'], { fetch: fetchGuides })).data).toMatchObject({ topic: 'nestjs:auth', markdown: '# Nest auth' });
  });

  it('an unknown topic lists the valid ones, the framework\'s own from its about.json (TBP-1348)', async () => {
    const next = await cli.run(['guide', 'nextjs', 'cobol'], { fetch: fetchGuides });
    expect(next.error).toMatchObject({ code: 'invalid' });
    expect(next.error?.['message']).toContain('cobol is not a guide topic. For nextjs: integration, auth, feature-flags. Without one: master,');
    const nest = await cli.run(['guide', 'cobol', 'nestjs'], { fetch: fetchGuides });
    expect(nest.error?.['message']).toContain('For nestjs: integration, auth, feature-flags, billing, team, branding.');
    const none = await cli.run(['guide', 'cobol'], { fetch: fetchGuides });
    expect(none.error?.['message']).toContain('With a framework: integration, auth, feature-flags, billing, team, branding. Without one: master, flags-master, billing-master');
    const unnamed = await cli.run(['guide', 'auth'], { fetch: fetchGuides });
    expect(unnamed.error).toMatchObject({ code: 'invalid' });
    expect(unnamed.error?.['message']).toContain('per framework');
    expect((await cli.run(['guide', 'auth', 'billing'], { fetch: fetchGuides })).error?.['message']).toContain('Give one topic');
  });

  it('reads every guide live from the guides branch, 1.0 folder, and never from main', async () => {
    await cli.run(['guide'], { fetch: fetchGuides });
    await cli.run(['guide', 'svelte', 'auth'], { fetch: fetchGuides });
    await cli.run(['guide', 'nestjs', 'auth'], { fetch: fetchGuides });
    await cli.run(['guide', 'flags', '--framework', 'nestjs'], { fetch: fetchGuides });
    expect(requested).toEqual([
      'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/prompts/auth-master-integration-prompt.md',
      'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/bridge-svelte/mcp/sdk-auth-prompt.md',
      // nestjs has no sdk-auth guide: the next file of the feature, still on v1
      'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/bridge-nestjs/mcp/sdk-auth-prompt.md',
      'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/bridge-nestjs/mcp/auth-prompt.md',
      'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/bridge-nestjs/mcp/feature-flags-prompt.md',
    ]);
  });

  it('a guide missing on the 1.0 line is missing: the 0.x text is never served in its place', async () => {
    expect((await cli.run(['guide', 'svelte', 'team'], { fetch: fetchGuides })).error).toMatchObject({ code: 'not-found' });
    const login = (await cli.run(['guide', 'decision', 'login'], { fetch: fetchGuides })).texts[0] as string;
    expect(login).not.toContain('0.x');
    expect(requested.some((url) => url.includes('/main/'))).toBe(false);
  });

  it('auth-core is the javascript framework: its integration and server guides', async () => {
    expect((await cli.run(['guide', 'javascript'], { fetch: fetchGuides })).texts).toEqual(['# Core integration']);
    expect((await cli.run(['guide', 'javascript', 'server'], { fetch: fetchGuides })).texts).toEqual(['# Core server']);
    expect(requested).toEqual(['https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/auth-core/mcp/integration-prompt.md', 'https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/auth-core/mcp/server-prompt.md']);
  });

  it("gives the guide of the project's version line: the installed one, else the one npm's alpha tag points to (TBP-1348)", async () => {
    const { mkdtempSync, writeFileSync, mkdirSync } = jest.requireActual<typeof import('node:fs')>('node:fs');
    const { join } = jest.requireActual<typeof import('node:path')>('node:path');
    const { tmpdir } = jest.requireActual<typeof import('node:os')>('node:os');
    const project = (deps: Record<string, string>, installed?: Record<string, string>): string => {
      const dir = mkdtempSync(join(tmpdir(), 'bridge-guide-project-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: deps }));
      for (const [name, version] of Object.entries(installed ?? {})) {
        mkdirSync(join(dir, 'node_modules', ...name.split('/')), { recursive: true });
        writeFileSync(join(dir, 'node_modules', ...name.split('/'), 'package.json'), JSON.stringify({ name, version }));
      }
      return dir;
    };
    const empty = project({});
    // Nothing installed: npm's alpha tag picks the line, and the JSON says what to install. No warning on top.
    const fresh = await cli.run(['guide', 'nextjs', '--project', empty, '--json'], { fetch: fetchGuides });
    expect(fresh.data).toEqual({ topic: 'nextjs:integration', markdown: '# Next integration', package: '@nebulr-group/bridge-nextjs', line: 1, version: '1.0.0-alpha.4', install: '@nebulr-group/bridge-nextjs@alpha' });
    expect(everything).toContain('https://registry.npmjs.org/-/package/@nebulr-group/bridge-nextjs/dist-tags');
    expect((await cli.run(['guide', 'nextjs', '--project', empty], { fetch: fetchGuides })).texts).toEqual(['# Next integration']);
    // Installed (node_modules first, else package.json): that version's line, and npm is not asked.
    everything.length = 0;
    const installed = await cli.run(['guide', 'nextjs', 'feature-flags', '--project', project({ '@nebulr-group/bridge-nextjs': '^1.0.0-alpha.1' }, { '@nebulr-group/bridge-nextjs': '1.0.0-alpha.5' }), '--json'], { fetch: fetchGuides });
    expect(installed.data).toMatchObject({ markdown: '# Next flags', line: 1, version: '1.0.0-alpha.5' });
    expect(installed.data).not.toHaveProperty('install');
    expect(everything.some((url) => url.startsWith(REGISTRY))).toBe(false);
    // A guide that needs a newer package: upgrade first.
    const old = await cli.run(['guide', 'nextjs', 'feature-flags', '--project', project({ '@nebulr-group/bridge-nextjs': '1.0.0-alpha.3' })], { fetch: fetchGuides });
    expect(old.error).toMatchObject({ code: 'invalid', hint: expect.stringContaining('@nebulr-group/bridge-nextjs@alpha') });
    expect((await cli.run(['guide', 'nextjs', 'feature-flags', '--project', empty, '--installed', '1.0.0-alpha.4'], { fetch: fetchGuides })).texts).toEqual(['# Next flags']);
    // A topic the line's about.json does not list has no guide, even where a file exists.
    expect((await cli.run(['guide', 'nextjs', 'team', '--project', empty], { fetch: fetchGuides })).error).toMatchObject({ code: 'not-found' });
    // A 0.x package installed: the frozen 0.x guide from the plugin's own repository, with what to install to use this Bridge.
    const zero = await cli.run(['guide', 'svelte', '--project', project({ '@nebulr-group/bridge-svelte': '~0.9.5' })], { fetch: fetchGuides });
    expect(zero.texts).toEqual(['# 0.x Svelte']);
    expect(zero.infos.join('\n')).toContain('@nebulr-group/bridge-svelte@alpha');
    // The auth topic of an about.json that lists sdk-auth; unknown fields are ignored.
    expect((await cli.run(['guide', 'angular', 'auth', '--project', empty], { fetch: fetchGuides })).texts).toEqual(['# Angular auth']);
    // A package unknown to npm and the guides: no guide, and never a hand-written "no plugin yet".
    const react = await cli.run(['guide', 'react', '--project', empty], { fetch: fetchGuides });
    expect(react.error).toMatchObject({ code: 'not-found' });
    expect(requested.filter((url) => url.includes('bridge-react/main'))).toEqual([]);
  });

  it('BRIDGE_GUIDES_BASE_URL reads the guides from another place, laid out the same way', async () => {
    const local = 'http://127.0.0.1:4599/guides';
    expect((await cli.run(['guide', 'svelte', 'billing'], { fetch: serve(local), env: { BRIDGE_GUIDES_BASE_URL: `${local}/` } })).texts).toEqual(['# Svelte billing']);
    expect(requested).toEqual([`${local}/bridge-cli/guides/v1/bridge-svelte/mcp/billing-prompt.md`]);
  });

  it('decision guides, with the closest master while one is not written', async () => {
    expect((await cli.run(['guide', 'decision', 'payments'], { fetch: fetchGuides })).texts).toEqual(['# Decide payments']);
    const unwritten = (await cli.run(['guide', 'decision', 'login'], { fetch: fetchGuides })).texts[0] as string;
    expect(unwritten).toContain('not written yet');
    expect(unwritten).toContain('# Master');
    expect((await cli.run(['guide', 'decision', 'nonsense'], { fetch: fetchGuides })).error).toMatchObject({ code: 'invalid' });
  });

  it('a journey gives its steps, its decision guide and the framework guide', async () => {
    const text = (await cli.run(['guide', 'add-paid-plan', '--framework', 'svelte'], { fetch: fetchGuides })).texts[0] as string;
    expect(text).toContain('# add-paid-plan — a Bridge journey');
    expect(text).toContain('## Decision guide: payments');
    expect(text).toContain('# Decide payments');
    expect(text).toContain('## svelte billing guide');
    expect(text).toContain('Product questions');
  });

  it.each(['add-login', 'add-paid-plan', 'add-feature-flag', 'add-teams', 'go-live', 'verify-setup', 'whats-wrong'])('%s asks for no check after the fact: no gate check, no terminal or browser checks (TBP-1348)', async (journey) => {
    const text = (await cli.run(['guide', journey], { fetch: fetchGuides })).texts[0] as string;
    for (const gone of ['check gates', 'Terminal checks', 'Browser checks', 'Heads up: not verified', 'Run the terminal checks', 'Prove it works']) expect(text).not.toContain(gone);
    expect(text).not.toContain('Social sign-in and MFA are not available');
  });

  it('verify-setup, a journey the developer starts, still names the CLI 1.0 commands that read the setup', async () => {
    const text = (await cli.run(['guide', 'verify-setup'], { fetch: fetchGuides })).texts[0] as string;
    expect(text).toContain('`bridge doctor`');
    expect(text).toContain('`bridge setup status`');
  });

  it('`bridge check gates` stays a command, listed in --help', async () => {
    const help = (await cli.run(['check', '--help'], { fetch: fetchGuides })).texts.join('');
    expect(help).toContain('gates');
  });

  it('add-login never has the assistant handle provider keys: the developer pastes them into the dashboard or runs the command themselves (as decisions/login.md says)', async () => {
    const text = (await cli.run(['guide', 'add-login'], { fetch: fetchGuides })).texts[0] as string;
    expect(text).toContain('they never go through you');
    expect(text).toContain('paste them into the dashboard (Authentication > Login');
    expect(text).toContain('in their own terminal');
    // Every sentence that names the command or the MCP tool says the developer runs it, or that the assistant never does.
    const naming = text.split(/(?<=\.)\s+/).filter((sentence) => /providers set|setup_social_provider/.test(sentence));
    expect(naming.length).toBeGreaterThan(0);
    for (const sentence of naming) expect(sentence).toMatch(/never run|in their own terminal|In that command/);
  });

  it('says what is missing, and what to do when the network is', async () => {
    expect((await cli.run(['guide', 'cobol'], { fetch: fetchGuides })).errors).not.toEqual([]);
    const offline = await cli.run(['guide'], { fetch: async () => Promise.reject(new TypeError('offline')) });
    expect(offline.error).toMatchObject({ code: 'network' });
  });

  it('list shows the journeys, the decisions and, per framework, its package, line and topics from npm and the guides', async () => {
    const listed = (await cli.run(['guide', 'list'], { fetch: fetchGuides })).data;
    expect(listed.journeys).toEqual(['add-login', 'add-paid-plan', 'add-feature-flag', 'add-teams', 'go-live', 'verify-setup', 'whats-wrong']);
    expect(listed.frameworks.nextjs).toEqual({ package: '@nebulr-group/bridge-nextjs', line: 1, version: '1.0.0-alpha.4', topics: ['integration', 'auth', 'feature-flags'] });
    expect(listed.frameworks.svelte).toEqual({ package: '@nebulr-group/bridge-svelte', line: 1, version: '1.0.0-alpha.17', topics: ['sdk-auth', 'billing'] });
    expect(listed).not.toHaveProperty('noPluginYet');
  });
});

describe('bridge guide mcp-and-cli', () => {
  const { readFileSync } = jest.requireActual<typeof import('node:fs')>('node:fs');
  const { join } = jest.requireActual<typeof import('node:path')>('node:path');
  const { docGateViolations } = jest.requireActual<typeof import('../gate-rules')>('../gate-rules');
  const guide = readFileSync(join(__dirname, '..', '..', 'prompts', 'mcp-and-cli.md'), 'utf8');

  it('reads the guide from the prompts, as the other guides', async () => {
    const files = { ...FILES, 'bridge-cli/guides/v1/prompts/mcp-and-cli.md': guide };
    const fetchIt = async (url: string) => {
      const body = (files as Record<string, string>)[url.replace('https://raw.githubusercontent.com/thebridgedev/', '')];
      return body === undefined ? new Response('404', { status: 404 }) : new Response(body, { status: 200, headers: { 'content-type': 'text/plain' } });
    };
    expect((await cli.run(['guide', 'mcp-and-cli'], { fetch: fetchIt })).texts).toEqual([guide]);
  });

  it("points at auth-core's MCP mode and CLI helper, and teaches no direct gate", () => {
    for (const name of ['bridgeMcpGuard', 'bridgeMcpMiddleware', 'createBridgeCli', 'bridge check mcp', 'bridge app mcp add']) expect(guide).toContain(name);
    expect(docGateViolations(guide)).toEqual([]);
  });
});

describe('bridge guide: one public place, read live', () => {
  const offline = async (): Promise<Response> => Promise.reject(new TypeError('offline'));

  it.each([
    ['guide', 'prompts/auth-master-integration-prompt.md'],
    ['guide mcp-and-cli', 'prompts/mcp-and-cli.md'],
    ['guide orientation', 'prompts/orientation.md'],
    ['guide decision teams', 'prompts/decisions/teams.md'],
    ['guide javascript server', 'auth-core/mcp/server-prompt.md'],
    ['guide nestjs auth', 'bridge-nestjs/mcp/sdk-auth-prompt.md'],
  ])('`bridge %s` reads %s from the guides branch, whatever the CLI version', async (command, file) => {
    const urls: string[] = [];
    const live = async (url: string) => {
      urls.push(url);
      return new Response(`# live ${url}`, { status: 200 });
    };
    const run = await cli.run(command.split(' '), { fetch: live, version: '1.0.0-alpha.9' });
    expect(run.exitCode).toBe(0);
    expect(urls.filter((url) => !url.startsWith(REGISTRY) && !url.endsWith('/about.json'))[0]).toBe(`https://raw.githubusercontent.com/thebridgedev/bridge-cli/guides/v1/${file}`);
  });

  it('without the network it says plainly that the guides could not be reached, and keeps no local copy', async () => {
    const run = await cli.run(['guide', 'mcp-and-cli'], { fetch: offline });
    expect(run.error).toMatchObject({ code: 'network' });
    expect(String(run.error?.['message'])).toContain("Bridge's guides could not be reached");
    expect(run.texts).toEqual([]);
  });
});

describe('about.json topics', () => {
  it('reads topics written as guide file names as topics: sdk-auth is auth, billing-prompt is billing; an unknown name is kept', () => {
    const about = parseAbout(JSON.stringify({ package: '@nebulr-group/bridge-angular', topics: ['sdk-auth', 'billing-prompt', 'mcp/team-prompt.md', 'Feature-Flags', 'something-new'], minVersion: { 'sdk-auth': '1.0.0-alpha.2', 'billing-prompt': '1.0.0-alpha.3' } }));
    expect(about?.topics).toEqual(['auth', 'billing', 'team', 'feature-flags', 'something-new']);
    expect(about?.minVersion).toEqual({ auth: '1.0.0-alpha.2', billing: '1.0.0-alpha.3' });
  });
});
