/**
 * The app's user fields and what its people sign in with (TBP-89, TBP-1006) on the version 2 routes the pinned contract lists:
 * `bridge auth user-fields list|add|set|remove` and `bridge auth sign-in-with`, a table by default and the envelope with --json.
 */
import { keyOf, table } from '../commands/user-fields.command';
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
const puts = () => fake.requests.filter((r) => r.method === 'PUT' && r.path.endsWith('/user-fields'));
const fields = (data: { fields: { key: string; atSignUp: string }[] }) => data.fields.map((each) => `${each.key}:${each.atSignUp}`);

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

describe('the table', () => {
  it('aligns each column under its heading, two spaces apart, with no trailing spaces', () => {
    expect(table(['A', 'LONGER'], [['first', 'x'], ['b', 'yy']])).toBe('A      LONGER\nfirst  x\nb      yy');
  });
  it('makes a key from a name as the dashboard does', () => {
    expect(keyOf('Company size')).toBe('companySize');
    expect(keyOf('  Customer number (EU) ')).toBe('customerNumberEU');
  });
});

describe('auth user-fields', () => {
  it('lists email (always required), the built-in fields and what people sign in with, as an aligned table', async () => {
    const shown = await cli.run(['auth', 'user-fields']);
    expect(shown.errors).toEqual([]);
    const text = shown.texts.join('');
    expect(text).toContain('Users sign in with: email');
    const lines = text.split('\n');
    const head = lines.find((line) => line.startsWith('FIELD')) as string;
    expect(head).toMatch(/^FIELD\s+NAME\s+TYPE\s+AT SIGN-UP$/);
    const at = head.indexOf('AT SIGN-UP');
    // Every row's last column starts where its heading does.
    for (const key of ['email', 'firstName', 'lastName', 'username', 'phoneNumber']) {
      const row = lines.find((line) => line.startsWith(`${key} `)) as string;
      expect(row).toBeDefined();
      expect(row.slice(at)).toMatch(/^(required \(always\)|optional|off)$/);
    }
    expect(lines.some((line) => /\s$/.test(line))).toBe(false);
    // The same with --json, and `list` says the same.
    const json = await cli.run(['auth', 'user-fields', 'list', '--json']);
    expect(fields(json.data)).toEqual(['email:required', 'firstName:optional', 'lastName:optional', 'username:off', 'phoneNumber:off']);
    expect(json.data.signInWith).toBe('email');
  });

  it("add asks the developer's decisions, then adds a field with a key made from its name, keeping the others", async () => {
    const asked = await cli.run(['auth', 'user-fields', 'add', 'Company size']);
    expect(asked.error).toMatchObject({ code: 'DECISION_NEEDED', fields: [{ name: 'type', flag: '--type <type>' }, { name: 'atSignUp', flag: '--at-sign-up <asked>' }] });
    expect(puts()).toEqual([]);
    const added = await cli.run(['auth', 'user-fields', 'add', 'Company size', '--type', 'whole-number', '--at-sign-up', 'required']);
    expect(added.errors).toEqual([]);
    expect(puts().at(-1)?.body).toEqual({ own: [{ label: 'companySize', userLabel: 'Company size', type: 'integer', signUp: 'required' }] });
    const text = added.texts.join('');
    expect(text).toContain('Added Company size (companySize).');
    expect(text).toMatch(/companySize\s+Company size\s+whole number\s+required/);
    const second = await cli.run(['auth', 'user-fields', 'add', 'Customer number', '--key', 'customerNo', '--type', 'pattern', '--pattern', '^C[0-9]{4}$', '--at-sign-up', 'optional', '--json']);
    expect(second.data).toMatchObject({ added: 'customerNo' });
    expect(fields(second.data)).toEqual(['email:required', 'firstName:optional', 'lastName:optional', 'username:off', 'phoneNumber:off', 'companySize:required', 'customerNo:optional']);
    expect((await cli.run(['auth', 'user-fields'])).texts.join('')).toContain('pattern ^C[0-9]{4}$');
  });

  it('refuses what Bridge would refuse, before anything is sent', async () => {
    expect((await cli.run(['auth', 'user-fields', 'add', 'Code', '--type', 'date', '--at-sign-up', 'optional'])).error).toMatchObject({ code: 'invalid', hint: expect.stringContaining('whole-number') });
    expect((await cli.run(['auth', 'user-fields', 'add', 'Code', '--type', 'text', '--at-sign-up', 'sometimes'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['auth', 'user-fields', 'add', 'Code', '--type', 'pattern', '--at-sign-up', 'optional'])).error).toMatchObject({ code: 'invalid', message: expect.stringContaining('needs its pattern') });
    expect((await cli.run(['auth', 'user-fields', 'add', 'Code', '--type', 'pattern', '--pattern', '([', '--at-sign-up', 'optional'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['auth', 'user-fields', 'add', 'Code', '--type', 'text', '--pattern', 'x', '--at-sign-up', 'optional'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['auth', 'user-fields', 'add', 'Username', '--type', 'text', '--at-sign-up', 'optional'])).error).toMatchObject({ code: 'conflict' });
    expect(puts()).toEqual([]);
  });

  it('set changes a built-in field only at sign-up, and an own field by key or name, keeping its key when renamed', async () => {
    const username = await cli.run(['auth', 'user-fields', 'set', 'Username', '--at-sign-up', 'required', '--json']);
    expect(puts().at(-1)?.body).toEqual({ builtIn: { username: 'required' } });
    expect(fields(username.data)).toContain('username:required');
    expect((await cli.run(['auth', 'user-fields', 'set', 'lastName', '--name', 'Surname'])).error).toMatchObject({ code: 'invalid', message: expect.stringContaining('built-in') });
    expect((await cli.run(['auth', 'user-fields', 'set', 'email', '--at-sign-up', 'off'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['auth', 'user-fields', 'set', 'nope', '--at-sign-up', 'off'])).error).toMatchObject({ code: 'not-found' });
    expect((await cli.run(['auth', 'user-fields', 'set', 'username'])).error).toMatchObject({ code: 'invalid', message: expect.stringContaining('Nothing to change') });
    await cli.run(['auth', 'user-fields', 'add', 'Company size', '--type', 'integer', '--at-sign-up', 'required']);
    const renamed = await cli.run(['auth', 'user-fields', 'set', 'company size', '--name', 'Employees', '--at-sign-up', 'optional']);
    expect(renamed.texts.join('')).toContain('Changed companySize.');
    expect(fake.userFields(appId)?.['own']).toEqual([{ label: 'companySize', userLabel: 'Employees', type: 'integer', regex: null, signUp: 'optional' }]);
  });

  it('remove: --dry-run says what goes, --yes removes it; a built-in field is switched off, never removed', async () => {
    await cli.run(['auth', 'user-fields', 'add', 'Company size', '--type', 'integer', '--at-sign-up', 'required']);
    const dry = await cli.run(['auth', 'user-fields', 'remove', 'Company size', '--dry-run']);
    expect(dry.texts.join('')).toContain('Would remove Company size (companySize)');
    expect((await cli.run(['auth', 'user-fields', 'remove', 'companySize'])).error).toMatchObject({ code: 'invalid', message: expect.stringContaining('--yes') });
    expect((fake.userFields(appId)?.['own'] as unknown[]).length).toBe(1);
    const removed = await cli.run(['auth', 'user-fields', 'remove', 'companySize', '--yes', '--json']);
    expect(removed.data).toMatchObject({ removed: 'companySize' });
    expect(fake.userFields(appId)?.['own']).toEqual([]);
    expect((await cli.run(['auth', 'user-fields', 'remove', 'username', '--yes'])).error).toMatchObject({ code: 'invalid', hint: expect.stringContaining('--at-sign-up off') });
  });

  it('a developer without apps.settings:manage is refused, as in the dashboard', async () => {
    fake.refuseFieldChanges();
    expect((await cli.run(['auth', 'user-fields', 'add', 'Company size', '--type', 'integer', '--at-sign-up', 'required'])).error).toMatchObject({ code: 'forbidden' });
  });

  it('says an older server has no user fields', async () => {
    fake.beOlderServer();
    expect((await cli.run(['auth', 'user-fields'])).error).toMatchObject({ code: 'not-offered' });
  });
});

describe('auth sign-in-with', () => {
  it("shows it; switching to username while sign-up asks none is the developer's decision; then username and back", async () => {
    expect((await cli.run(['auth', 'sign-in-with'])).texts.join('')).toContain('Users sign in with: email');
    const asked = await cli.run(['auth', 'sign-in-with', 'username']);
    expect(asked.error).toMatchObject({ code: 'DECISION_NEEDED', fields: [{ name: 'askUsername', flag: '--ask-username <asked>' }] });
    expect(fake.requests.filter((r) => r.method === 'PATCH')).toEqual([]);
    const done = await cli.run(['auth', 'sign-in-with', 'username', '--ask-username', 'required', '--json']);
    expect(done.errors).toEqual([]);
    expect(fake.requests.filter((r) => r.method === 'PATCH').at(-1)?.body).toEqual({ signInWith: 'username' });
    expect(done.data.signInWith).toBe('username');
    expect(fields(done.data)).toContain('username:required');
    const text = (await cli.run(['auth', 'sign-in-with'])).texts.join('');
    expect(text).toContain('Users sign in with: username (codes, password resets and invites still go to their email)');
    expect((await cli.run(['auth', 'sign-in-with', 'email'])).texts.join('')).toContain('People now sign in with their email.');
    expect((await cli.run(['auth', 'sign-in-with', 'phone'])).error).toMatchObject({ code: 'invalid' });
    expect((await cli.run(['auth', 'sign-in-with', 'email', '--ask-username', 'required'])).error).toMatchObject({ code: 'invalid' });
  });

  it('needs a recent sign-in, and a refusal leaves the username field as it was', async () => {
    fake.advance(10 * 60_000);
    const stale = await cli.run(['auth', 'sign-in-with', 'username', '--ask-username', 'required']);
    expect(stale.error).toMatchObject({ code: 'reauthenticate' });
    expect(puts()).toEqual([]);
  });
});
