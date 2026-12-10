/**
 * The CLI names its version in Bridge-Client on every call with a credential (TBP-1257), so the command center of the app
 * a command acts on shows "bridge-cli 1.0.0-alpha.6". It sends no report of its own any more.
 */
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  await cli.run(['app', 'use', appId]);
});
afterEach(() => cli.cleanup());

describe('Bridge-Client', () => {
  it('goes with every call that carries the developer token, naming the CLI and its version; no packages-seen report', async () => {
    const before = fake.requests.length;
    await cli.run(['key', 'list'], { version: '1.0.0-alpha.6' });
    const made = fake.requests.slice(before);
    const withToken = made.filter((each) => each.headers['authorization'] !== undefined);
    expect(withToken.length).toBeGreaterThan(0);
    for (const each of withToken) expect(each.headers['bridge-client']).toBe('bridge-cli/1.0.0-alpha.6');
    expect(fake.requests.some((each) => each.path.endsWith('/packages-seen'))).toBe(false);
  });

  it('is not sent without a credential, nor when the CLI does not know its version', async () => {
    const before = fake.requests.length;
    await cli.run(['key', 'list']);
    for (const each of fake.requests.slice(before)) expect(each.headers['bridge-client']).toBeUndefined();
    for (const each of fake.requests.filter((request) => request.headers['authorization'] === undefined && request.headers['x-api-key'] === undefined)) {
      expect(each.headers['bridge-client']).toBeUndefined();
    }
  });
});
