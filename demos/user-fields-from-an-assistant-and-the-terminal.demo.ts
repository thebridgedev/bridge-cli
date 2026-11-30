import { test, expect } from '../demo-kit';
import { Assistant, MCP } from '@e2e/helpers/assistant.js';
import { Cli, CLI_BIN, LOOPBACK, signInAddress } from '@e2e/helpers/cli.js';
import { demoApp, demoAs } from '@e2e/helpers/m42.js';
import { STACK } from '@e2e/helpers/stack.js';

/**
 * TBP-1006 (milestone TBP-M52, owner demo feedback 30 Nov): the app's user fields and what its people sign in with (TBP-89), set from
 * a developer's assistant through Bridge's MCP server and from the terminal with the CLI, not only in the dashboard.
 *
 * Built from the feature spec bridge-server e2e/features/tbp-1006-user-fields-from-an-assistant.spec.ts (same steps and data), run in
 * the local test stack's network (run-demo.sh --in-stack). The assistant is the e2e stand-in for a coding assistant's MCP client (it
 * registers, the developer approves in the dashboard, it calls the tools with its own token); each tool call is shown as the
 * assistant's request and Bridge's answer in a terminal window.
 *
 * Re-run (stack m52fb up):
 *   ~/Workflows/bin/run-demo.sh TBP-M52 <bridge-cli>/demos/user-fields-from-an-assistant-and-the-terminal.demo.ts \
 *     --journey <bridge-server>/e2e/features/tbp-1006-user-fields-from-an-assistant.spec.ts --in-stack m52fb
 */

/**
 * One MCP tool call with the assistant's token (from the environment, never on screen). Prints Bridge's answer as the assistant reads
 * it: a refusal's code, message and the questions for the developer; a success's facts, then the fields as aligned columns.
 */
const CALL = `node -e '
const [tool, args] = [process.env.TOOL, JSON.parse(process.env.ARGS)];
fetch(process.env.MCP_URL, { method: "POST", headers: { authorization: "Bearer " + process.env.MCP_TOKEN, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) })
  .then((r) => r.text()).then((raw) => {
    const line = raw.trim().startsWith("{") ? raw : raw.split("\\n").find((l) => l.startsWith("data:")).slice(5);
    const answer = JSON.parse(JSON.parse(line).result.content[0].text);
    if (!answer.success) {
      console.log(answer.error.code + ": " + answer.error.message);
      for (const f of answer.error.fields ?? []) console.log("  ? " + f.question + "  [" + f.options.join(" | ") + "]");
      return;
    }
    const { fields, ...facts } = answer.data;
    for (const [k, v] of Object.entries(facts)) console.log(k + ": " + v);
    console.log("");
    const rows = [["KEY", "NAME", "TYPE", "AT SIGN-UP"], ...fields.map((f) => [f.key, f.name, f.type, f.atSignUp])];
    const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
    for (const r of rows) console.log(r.map((c, i) => (i < 3 ? c.padEnd(w[i]) : c)).join("  "));
  })'`;

test('New settings: owner feedback 30 Nov', async ({ demo }) => {
	const { page, step, click, show } = demo;
	const app = await demoApp({ name: 'Acme Notes' });
	// The stack's demo app stands in for the developer's app (its issuer swapped to this one), as the feature spec's demoContext does.
	await demoAs(page.context(), app);
	const assistant = await new Assistant().start('Claude Code');
	const ask = (tool: string, args: Record<string, unknown>, said: string) =>
		demo.terminal(CALL, { shown: `# the assistant calls ${tool} ${said}`, title: 'assistant → Bridge MCP', env: { MCP_URL: MCP, MCP_TOKEN: assistant.token, TOOL: tool, ARGS: JSON.stringify({ app: app.appId, ...args }) } });

	await step('The developer signs in to the Bridge dashboard', async () => {
		await page.goto(STACK.dashboard);
		await demo.type(page.locator('#login-email'), app.developer.email);
		await page.locator('#login-password').fill(app.developer.password);
		await click(page.locator('[data-bridge-sign-in-step="credentials"] button[type="submit"]'));
		await page.waitForURL((url) => url.origin === new URL(STACK.dashboard).origin && !url.pathname.startsWith('/account'), { timeout: 30_000 });
	});

	await step('Their coding assistant connects to Bridge: the developer approves it, and allows what it may do', async () => {
		await page.goto(assistant.authorizeUrl());
		await show(page.locator('[data-connect="asking"]'));
		await click(page.locator('[data-connect="approve"]'));
		await show(page.locator('[data-consent="asking"]'));
		await click(page.locator('[data-consent="allow"]'));
		await page.waitForURL((url) => url.href.startsWith(assistant.redirectUri), { timeout: 20_000 });
		await assistant.trade();
	});

	await step('Asked for the app\'s user fields, the assistant lists them: email always required, the built-in fields, what people sign in with', async () => {
		const { output } = await ask('list_user_fields', {}, '{}');
		expect(output).toContain('signInWith: email');
	});

	await step('Asked to add "Company size", the assistant is told to ask the developer first: what it holds, and whether sign-up asks it', async () => {
		const { output } = await ask('add_user_field', { name: 'Company size' }, '{ name: "Company size" }');
		expect(output).toContain('DECISION_NEEDED');
	});

	await step('With the developer\'s answers (a whole number, required) the field is added, with the key companySize', async () => {
		const { output } = await ask('add_user_field', { name: 'Company size', type: 'integer', atSignUp: 'required' }, '{ name: "Company size", type: "integer", atSignUp: "required" }');
		expect(output).toMatch(/companySize\s+Company size\s+integer\s+required/);
	});

	await step('Sign-up asks a username, and people sign in with it (codes and resets still go to their email)', async () => {
		await ask('update_user_field', { field: 'username', atSignUp: 'required' }, '{ field: "username", atSignUp: "required" }');
		const { output } = await ask('update_sign_in_with', { signInWith: 'username' }, '{ signInWith: "username" }');
		expect(output).toContain('signInWith: username');
	});

	await step('The dashboard\'s Authentication › Sign-up shows what the assistant set', async () => {
		await page.goto(`${STACK.dashboard}/auth?tab=signup`);
		await expect(page.getByLabel('Name of Company size')).toHaveValue('Company size');
		await expect(page.getByTestId('sign-in-with-select')).toContainText('Username');
		await show(page.getByTestId('user-fields'));
	});

	await step('The app\'s sign-up screen asks for a username and the company size', async () => {
		await page.goto(`${STACK.demo}/auth/sign-up`);
		await expect(page.locator('#signup-username')).toBeVisible({ timeout: 20_000 });
		await show(page.getByLabel('Company size'));
	});

	const cli = new Cli();
	const bridge = (args: string) => `node ${CLI_BIN} --app ${app.appId} ${args}`;
	await step('From the terminal: `bridge auth login` signs the developer in through the dashboard', async () => {
		const login = cli.login();
		await page.goto(await signInAddress(login));
		await expect(page.locator('[data-connect="asking"]')).toBeVisible({ timeout: 20_000 });
		await click(page.locator('[data-connect="approve"]'));
		await page.waitForURL(LOOPBACK, { timeout: 20_000 });
		const done = await login.done;
		expect(done.code, done.stderr).toBe(0);
	});

	await step('`bridge auth user-fields` prints the same fields as a table', async () => {
		const { output } = await demo.terminal(bridge('auth user-fields'), { shown: 'bridge auth user-fields', env: cli.env, title: 'acme-notes', clear: true });
		expect(output).toMatch(/companySize\s+Company size\s+whole number\s+required/);
	});

	await step('`bridge auth user-fields add` adds a field; without --type and --at-sign-up it asks instead of guessing', async () => {
		await demo.terminal(bridge('auth user-fields add "Referral code"'), { shown: 'bridge auth user-fields add "Referral code"', env: cli.env, expectExit: 'any' });
		const { output } = await demo.terminal(bridge('auth user-fields add "Referral code" --type pattern --pattern "^R[0-9]{3}$" --at-sign-up optional'), { shown: 'bridge auth user-fields add "Referral code" --type pattern --pattern "^R[0-9]{3}$" --at-sign-up optional', env: cli.env });
		expect(output).toContain('Added Referral code (referralCode).');
	});

	await step('Back in the dashboard, the field added from the terminal is there too', async () => {
		await page.goto(`${STACK.dashboard}/auth?tab=signup`);
		await expect(page.getByLabel('Name of Referral code')).toHaveValue('Referral code');
		await show(page.getByTestId('user-field-referralCode'));
	});
	assistant.close();
});
