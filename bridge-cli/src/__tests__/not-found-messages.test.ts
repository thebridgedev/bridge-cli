/** TBP-1206: a plan, product, metric or tax key the app does not have is named, with the command that lists the keys. */
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

describe('a missing catalog key says which one, and where to find the right one', () => {
  let fake: FakeBridge;
  let cli: ReturnType<typeof createCli>;

  beforeEach(async () => {
    fake = createFakeBridge();
    fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
    cli = createCli(fake);
    await cli.signIn();
    const appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
    await cli.run(['app', 'use', appId]);
  });
  afterEach(() => {
    expect(fake.violations).toEqual([]);
    cli.cleanup();
  });

  it('plan limit set on a plan the app does not have names the plan and bridge plan list (the owner\'s case)', async () => {
    const done = await cli.run(['plan', 'limit', 'set', 'enterprise', 'seats=10']);
    expect(done.error).toMatchObject({
      code: 'not-found',
      status: 404,
      message: 'No plan "enterprise" in this app. See its plans with: bridge plan list',
      hint: "`bridge plan list` shows the app's plans and their keys.",
    });
  });

  it.each([
    [['plan', 'get', 'enterprise']],
    [['plan', 'update', 'enterprise', '--name', 'Enterprise']],
    [['plan', 'archive', 'enterprise']],
    [['plan', 'delete', 'enterprise']],
    [['plan', 'feature', 'add', 'enterprise', 'sso']],
    [['plan', 'price', 'remove', 'enterprise', 'EUR/month']],
    [['plan', 'usage-price', 'remove', 'enterprise', 'api.calls']],
  ])('every plan command: %j', async (argv) => {
    const done = await cli.run(argv);
    expect(done.error).toMatchObject({ code: 'not-found', message: 'No plan "enterprise" in this app. See its plans with: bridge plan list' });
  });

  it('a product', async () => {
    for (const argv of [['product', 'get', 'hotline'], ['product', 'archive', 'hotline'], ['product', 'delete', 'hotline']]) {
      expect((await cli.run(argv)).error).toMatchObject({ code: 'not-found', message: 'No product "hotline" in this app. See its products with: bridge product list' });
    }
  });

  it('a metric', async () => {
    expect((await cli.run(['metric', 'remove', 'exports'])).error).toMatchObject({
      code: 'not-found',
      message: 'No metric "exports" in this app. See its metrics with: bridge metric list',
    });
  });

  it('a tax rate', async () => {
    expect((await cli.run(['tax', 'remove', 'se'])).error).toMatchObject({
      code: 'not-found',
      message: 'No tax rate for "SE" in this app. See its tax rates with: bridge tax list',
    });
  });

  it('leaves other refusals as Bridge said them', async () => {
    expect((await cli.run(['plan', 'create', 'pro', '--name', 'Pro', '--price', '10 EUR/month', '--no-trial'])).error).toBeUndefined();
    const again = await cli.run(['plan', 'create', 'pro', '--name', 'Pro', '--price', '10 EUR/month', '--no-trial']);
    expect(again.error).toMatchObject({ code: 'conflict' });
    expect(String((again.error as { message: string }).message)).not.toContain('See its plans');
  });
});
