/** The CLI tells Bridge its version for the app it acts on (TBP-868), so the app's command center shows "bridge-cli 1.0.0-alpha.6". */
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const seen = () => fake.requests.filter((each) => each.method === 'POST' && each.path.endsWith('/packages-seen'));

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  await cli.run(['app', 'use', appId]);
});
afterEach(() => cli.cleanup());

describe('the package seen', () => {
  it('a command on an app says the CLI and its version once, as the developer', async () => {
    const before = seen().length;
    await cli.run(['key', 'list'], { version: '1.0.0-alpha.6' });
    await tick();
    const said = seen().slice(before);
    expect(said.map((each) => [each.path, each.body])).toEqual([[`/v2/app-registry/apps/${appId}/packages-seen`, { package: 'bridge-cli', version: '1.0.0-alpha.6' }]]);
    expect(said[0]?.headers['authorization']).toMatch(/^Bearer /);
  });

  it('a command on no app says nothing; BRIDGE_NO_PACKAGE_SEEN silences it; a failing call changes nothing for the command', async () => {
    const before = seen().length;
    await cli.run(['app', 'list'], { version: '1.0.0-alpha.6' });
    await cli.run(['key', 'list'], { version: '1.0.0-alpha.6', env: { BRIDGE_NO_PACKAGE_SEEN: 'true' } });
    await tick();
    expect(seen().length).toBe(before);
    const failing: typeof fake.fetch = (input, init) => (String(input).endsWith('/packages-seen') ? Promise.reject(new TypeError('offline')) : fake.fetch(input, init));
    const done = await cli.run(['key', 'list'], { version: '1.0.0-alpha.6', fetch: failing });
    expect(done.error).toBeUndefined();
    expect(Array.isArray(done.data)).toBe(true);
  });
});
