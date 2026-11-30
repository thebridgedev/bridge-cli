/** An app's own traffic limit (TBP-86): Bridge's operators only, on any customer's app. */
import { checkPerMinute } from '../api/traffic-limits';
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let portal: string;
let staging: string;

beforeEach(() => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'ops@example.com', password: 'correct horse', workspaces: [{ id: 'ws-ops', name: 'Bridge operators' }] });
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  fake.setOperatorsWorkspace('ws-ops');
  portal = fake.addApp({ name: 'Acme Portal', owner: 'ws-acme' });
  staging = fake.addApp({ name: 'Acme Staging', owner: 'ws-acme' });
  cli = createCli(fake);
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
});

const last = (method: string, suffix: string) => fake.requests.filter((r) => r.method === method && r.path.endsWith(suffix)).pop();

describe('app traffic-limit', () => {
  it('set: an operator sets a customer app\'s limit, as a whole number', async () => {
    await cli.signIn('ops@example.com');
    const done = await cli.run(['app', 'traffic-limit', 'set', portal, '25,000']);
    expect(done.errors).toEqual([]);
    expect(last('PUT', `/v2/app-registry/apps/${portal}/traffic-limit`)?.body).toEqual({ perMinute: 25_000 });
    expect(done.data).toEqual({ id: portal, name: 'Acme Portal', state: 'active', owner: { workspace: 'ws-acme' }, trafficLimit: 25_000 });
    expect(done.infos.join('\n')).toContain('Acme Portal');
  });

  it('clear: the plan\'s limit applies again', async () => {
    await cli.signIn('ops@example.com');
    await cli.run(['app', 'traffic-limit', 'set', portal, '25000']);
    const done = await cli.run(['app', 'traffic-limit', 'clear', portal]);
    expect(done.errors).toEqual([]);
    expect(last('DELETE', `/v2/app-registry/apps/${portal}/traffic-limit`)).toBeDefined();
    expect(done.data.trafficLimit).toBeNull();
  });

  it('list --workspace: the apps the workspace owns, with their own limits', async () => {
    await cli.signIn('ops@example.com');
    await cli.run(['app', 'traffic-limit', 'set', staging, '15000']);
    const done = await cli.run(['app', 'traffic-limit', 'list', '--workspace', 'ws-acme']);
    expect(done.errors).toEqual([]);
    expect(done.data).toEqual([
      expect.objectContaining({ id: portal, name: 'Acme Portal', trafficLimit: null }),
      expect.objectContaining({ id: staging, name: 'Acme Staging', trafficLimit: 15_000 }),
    ]);
    expect((await cli.run(['app', 'traffic-limit', 'list'])).error).toMatchObject({ code: 'usage' });
  });

  it('anyone who is not one of Bridge\'s operators is told so, and nothing changes', async () => {
    await cli.signIn('dev@example.com');
    for (const args of [['set', portal, '25000'], ['clear', portal], ['list', '--workspace', 'ws-acme']]) {
      const done = await cli.run(['app', 'traffic-limit', ...args]);
      expect(done.error).toMatchObject({ code: 'not-found', status: 404, message: "Only Bridge's operators can change traffic limits." });
    }
    expect(fake.apps.get(portal)?.['trafficLimit']).toBeUndefined();
  });

  it('refuses a number Bridge does not take before asking it', async () => {
    await cli.signIn('ops@example.com');
    for (const bad of ['0', '10000001', '1.5', 'lots']) {
      expect((await cli.run(['app', 'traffic-limit', 'set', portal, bad])).error).toMatchObject({ code: 'invalid' });
    }
    expect(last('PUT', `/v2/app-registry/apps/${portal}/traffic-limit`)).toBeUndefined();
  });
});

describe('checkPerMinute', () => {
  it('reads 1 to 10,000,000 with or without separators', () => {
    expect(checkPerMinute('25,000')).toBe(25_000);
    expect(checkPerMinute('25_000')).toBe(25_000);
    expect(checkPerMinute('1')).toBe(1);
    expect(checkPerMinute('10000000')).toBe(10_000_000);
    expect(() => checkPerMinute('-5')).toThrow(/from 1 to 10,000,000/);
  });
});
