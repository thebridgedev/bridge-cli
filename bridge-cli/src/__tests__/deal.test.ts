/**
 * `bridge workspace deal get|set|remove` (TBP-846): one workspace's deal, set from a JSON file, on Billing's console route with the
 * developer's sign-in (billing.deal:manage on Bridge's side); removing it returns list prices from the next period.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  fake.addWorkspace(appId, { id: 'cust-1', name: 'Customer One', state: 'active' }, []);
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
});

describe('workspace deal', () => {
  it('set from a JSON file, get, and remove, on the workspace found by its name', async () => {
    const deal = { plan: 'pro', interval: 'month', lines: [{ kind: 'plan', key: 'pro', change: 'percent_off', value: 20, months: 6 }], paysBy: { method: 'invoice', daysUntilDue: 30 } };
    const file = join(mkdtempSync(join(tmpdir(), 'deal-')), 'deal.json');
    writeFileSync(file, JSON.stringify(deal));
    const set = await cli.run(['workspace', 'deal', 'set', 'Customer One', '--file', file]);
    expect(set.error).toBeUndefined();
    expect(last('PUT', `/apps/${appId}/workspaces/cust-1/payer/deal`)?.body).toEqual(deal);
    expect((await cli.run(['workspace', 'deal', 'get', 'Customer One'])).data).toMatchObject({ deal: { plan: 'pro' }, paysBy: { method: 'card' } });
    expect((await cli.run(['workspace', 'deal', 'remove', 'cust-1'])).data).toMatchObject({ deal: null });
    expect(last('DELETE', '/payer/deal')?.headers['authorization']).toMatch(/^Bearer /);
  });

  it('refuses a file that is not one JSON object, sending nothing', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'deal-')), 'deal.json');
    writeFileSync(file, '[1, 2]');
    expect((await cli.run(['workspace', 'deal', 'set', 'Customer One', '--file', file])).error).toMatchObject({ code: 'invalid' });
    writeFileSync(file, '{ not json');
    expect((await cli.run(['workspace', 'deal', 'set', 'Customer One', '--file', file])).error).toMatchObject({ code: 'invalid' });
    expect(last('PUT', '/payer/deal')).toBeUndefined();
  });

  it('@TBP-1015 billing-details set and invoices issued, on the console routes', async () => {
    await cli.run(['workspace', 'billing-details', 'set', 'Customer One', '--company', 'Northwind AB', '--vat', 'SE556677889901', '--invoice-email', 'ap@northwind.example']);
    expect(last('PATCH', '/workspaces/cust-1/payer')?.body).toEqual({ name: 'Northwind AB', taxId: 'SE556677889901', invoiceEmail: 'ap@northwind.example' });
    expect((await cli.run(['workspace', 'billing-details', 'set', 'Customer One'])).error).toMatchObject({ code: 'invalid' });
    await cli.run(['invoices', 'issued', 'Customer One', 'b1', '--number', '2026-0042', '--url', 'https://books.example/42.pdf']);
    expect(last('POST', '/invoices/b1/issued')?.body).toEqual({ number: '2026-0042', url: 'https://books.example/42.pdf' });
    await cli.run(['invoices', 'list', 'Customer One', '--status', 'open']);
    expect(last('GET', '/workspaces/cust-1/invoices')).toBeDefined();
  });
});
