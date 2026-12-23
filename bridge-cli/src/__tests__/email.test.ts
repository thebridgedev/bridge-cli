/**
 * `bridge email list|unblock` (TBP-651): the app's sent emails and what happened to each, in the dashboard's words, and lifting the block
 * on an address, for this app only, on the version 2 routes the contract lists.
 */
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
const last = (method: string, part: string) => fake.requests.filter((r) => r.method === method && r.path.includes(part)).pop();

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  await cli.run(['app', 'use', appId]);
  fake.addDelivery(appId, { to: 'bob@acme.example', state: 'delivered' });
  fake.addDelivery(appId, { to: 'anna@acme-reprots.example', state: 'bounced', reason: 'no-mailbox', explained: 'The address does not exist: the receiving mail server said so.' });
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
});

describe('email list', () => {
  it('lists newest first with the status and the plain reason, and narrows by address and to problems', async () => {
    const all = await cli.run(['email', 'list']);
    expect(all.errors).toEqual([]);
    expect(all.data.emails).toEqual([
      { id: expect.any(String), to: 'anna@acme-reprots.example', subject: "You're invited", template: 'INVITE_NEW', status: 'Bounced', reason: 'The address does not exist: the receiving mail server said so.', from: 'Acme <hello@acme.example>', sentAt: expect.any(String) },
      expect.objectContaining({ to: 'bob@acme.example', status: 'Delivered', reason: null }),
    ]);
    expect(JSON.stringify(all.data)).not.toContain('<html');
    expect((await cli.run(['email', 'list', '--to', 'anna@'])).data.emails).toHaveLength(1);
    expect(last('GET', '/deliveries')?.query.get('to')).toBe('anna@');
    expect((await cli.run(['email', 'list', '--problems'])).data.emails.map((each: { to: string }) => each.to)).toEqual(['anna@acme-reprots.example']);
    expect(last('GET', '/deliveries')?.query.get('problems')).toBe('true');
    await cli.run(['email', 'list', '--limit', '500']);
    expect(last('GET', '/deliveries')?.query.get('limit')).toBe('100');
  });
});

describe('email unblock', () => {
  it('lifts the block on an address, once; an address not blocked is not found', async () => {
    fake.suppressions(appId).push({ address: 'anna@acme-reprots.example', reason: 'bounce' });
    const done = await cli.run(['email', 'unblock', 'Anna@acme-reprots.example']);
    expect(done.errors).toEqual([]);
    expect(done.data).toMatchObject({ unblocked: 'anna@acme-reprots.example' });
    expect(last('DELETE', '/suppressions/')).toBeDefined();
    expect(fake.suppressions(appId)).toHaveLength(0);
    expect((await cli.run(['email', 'unblock', 'anna@acme-reprots.example'])).error).toMatchObject({ code: 'not-found' });
    expect((await cli.run(['email', 'unblock', 'not-an-address'])).error).toMatchObject({ code: 'invalid' });
  });
});
