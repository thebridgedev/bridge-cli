/**
 * A plain request ("a Pro plan, N included, then $1 each") must work from the CLI's help alone (TBP-1211):
 * `bridge key create --help` names the privilege each server feature needs, the plan, metric, usage-price, limit and
 * key help point to `bridge guide billing`, and `bridge key privileges` lists what a key may hold, which
 * `bridge privilege list` (the app's own privileges only) does not.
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
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
});

/** The help as one line: commander wraps it to the terminal's width. */
const help = async (args: string[]) => (await cli.run([...args, '--help'])).texts.join('').replace(/\s+/g, ' ');

describe('help for a plain plan request', () => {
  it('key create --help names the privilege for counting usage and plan limits, and the others', async () => {
    const text = await help(['key', 'create']);
    expect(text).toContain('billing.usage:write');
    expect(text).toContain('flags.discoveries:write');
    expect(text).toContain('bridge key privileges');
    expect(text).toContain('bridge guide billing');
  });

  it.each([
    [['plan']],
    [['plan', 'create']],
    [['plan', 'usage-price']],
    [['plan', 'usage-price', 'set']],
    [['plan', 'limit']],
    [['plan', 'limit', 'set']],
    [['metric']],
    [['metric', 'set']],
    [['key']],
    [['key', 'create']],
  ])('%j --help points to bridge guide billing', async (args) => {
    expect(await help(args)).toContain('bridge guide billing');
  });

  it('privilege list --help says built-in privileges are not listed and where they are', async () => {
    const text = await help(['privilege', 'list']);
    expect(text).toContain('built-in');
    expect(text).toContain('bridge key privileges');
  });
});

describe('key privileges', () => {
  it('lists what an app key may hold, Bridge\'s own included, with your sign-in', async () => {
    const done = await cli.run(['key', 'privileges']);
    expect(done.errors).toEqual([]);
    expect(done.data).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'billing.usage:write' }), expect.objectContaining({ key: 'flags.discoveries:write' })]));
    const call = fake.requests.filter((r) => r.path === `/v2/accounts/apps/${appId}/key-privileges`).pop();
    expect(call?.method).toBe('GET');
    expect(call?.headers['authorization']).toMatch(/^Bearer /);
    expect(fake.keyMints()).toEqual([]);
  });

  it('privilege list stays the app\'s own: empty until the app makes one', async () => {
    expect((await cli.run(['privilege', 'list'])).data).toEqual([]);
    await cli.run(['privilege', 'create', 'POSTS_WRITE']);
    const listed = (await cli.run(['key', 'privileges'])).data as { key: string }[];
    expect(listed.map((each) => each.key)).toContain('POSTS_WRITE');
  });
});
