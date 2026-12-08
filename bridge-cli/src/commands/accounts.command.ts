import { readFileSync } from 'node:fs';
import type { Command } from 'commander';
import { appInvites, invites, members, privileges, roles, workspaces, type InviteFields, type RoleFields } from '../api/accounts.js';
import { CliError, decisionNeeded, isCliError } from '../core/errors.js';
import { action, collect, type Context, type Deps } from './context.js';

const KEY_NOTE = " Acts with your sign-in; with BRIDGE_APP_KEY set, as the app's server with that key.";

/**
 * An invite Bridge would not send because the app has no email-links
 * address: say where to add one. For the developer's own workspace there is
 * nothing to add here, and Bridge's message stands.
 */
function withEmailLinksHint(error: unknown, appWorkspace: boolean): never {
  if (appWorkspace && isCliError(error) && error.kind === 'conflict' && /email-links/i.test(error.message)) {
    throw new CliError('conflict', error.message, {
      status: error.status,
      details: error.details,
      hint: "Add the page that opens your app's email links: `bridge app address add <url> --use email-links`.",
    });
  }
  throw error;
}

/**
 * Which role an invitee joins with is the developer's decision: stop and ask, offering the app's role keys and naming
 * the default as a starting suggestion, when `--role` is not given. Nothing is sent.
 */
export async function roleDecision(ctx: Context, workspace: string | undefined, command = 'bridge invite send'): Promise<never> {
  const field = { name: 'role', question: 'Which role should this person get? (a role key from `bridge role list`; the default role is only a starting suggestion)', type: 'string' as const, flag: '--role <key>' };
  let keys: string[] = [];
  let fallback: string | undefined;
  if (workspace !== undefined) {
    try {
      const listed = await roles.list(await ctx.door());
      keys = listed.map((each) => each.key);
      fallback = listed.find((each) => each.isDefault === true)?.key;
    } catch {
      // The roles could not be read: ask all the same.
    }
  }
  throw decisionNeeded(
    command,
    [keys.length > 0 ? { ...field, type: 'enum', options: keys } : field],
    fallback === undefined ? (workspace === undefined ? undefined : '`bridge role list` shows the role keys.') : `The app's default role is ${fallback}; pass it explicitly if that is what the developer wants.`,
  );
}

function roleFields(opts: { name?: string; description?: string; privilege?: string[]; default?: boolean }): RoleFields {
  return {
    ...(opts.name === undefined ? {} : { name: opts.name }),
    ...(opts.description === undefined ? {} : { description: opts.description }),
    ...(opts.privilege === undefined ? {} : { privileges: opts.privilege }),
    ...(opts.default === undefined ? {} : { isDefault: opts.default }),
  };
}

export function registerAccountCommands(program: Command, deps: Deps): void {
  const role = program.command('role').description(`The app's roles and the privileges each holds.${KEY_NOTE}`);
  role.command('list').action(
    action(deps, async (ctx) => {
      ctx.io.result(await roles.list(await ctx.door()));
    }),
  );
  role
    .command('create <key>')
    .requiredOption('--name <name>', 'The role\'s name')
    .option('--description <text>', 'What the role is for')
    .option('--privilege <privilege>', 'A privilege it holds; repeat for several', collect)
    .option('--default', 'New members get this role')
    .action(
      action(deps, async (ctx, key: string, opts: { name: string; description?: string; privilege?: string[]; default?: boolean }) => {
        ctx.io.result(await roles.create(await ctx.door(), { ...roleFields(opts), key, name: opts.name }));
      }),
    );
  role
    .command('update <role>')
    .description('Change a role, by its key or id. --privilege replaces the role\'s privileges')
    .option('--name <name>', 'The role\'s name')
    .option('--description <text>', 'What the role is for')
    .option('--privilege <privilege>', 'A privilege it holds; repeat for several', collect)
    .option('--default', 'New members get this role')
    .action(
      action(deps, async (ctx, which: string, opts: { name?: string; description?: string; privilege?: string[]; default?: boolean }) => {
        const fields = roleFields(opts);
        if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change.');
        ctx.io.result(await roles.update(await ctx.door(), which, fields));
      }),
    );
  role.command('delete <role>').action(
    action(deps, async (ctx, which: string) => {
      ctx.io.result(await roles.remove(await ctx.door(), which));
    }),
  );

  const privilege = program.command('privilege').description(`The app's own privileges, which roles hold. Bridge's built-in ones (users:read, billing:read, …) are not listed; \`bridge key privileges\` lists every privilege an app key may hold.${KEY_NOTE}`);
  privilege.command('list').description('The privileges this app made (an empty list means it made none yet); built-in ones are not listed: `bridge key privileges` shows them all').action(
    action(deps, async (ctx) => {
      ctx.io.result(await privileges.list(await ctx.door()));
    }),
  );
  privilege
    .command('create <key>')
    .option('--description <text>', 'What it allows')
    .action(
      action(deps, async (ctx, key: string, opts: { description?: string }) => {
        ctx.io.result(await privileges.create(await ctx.door(), { key, ...(opts.description === undefined ? {} : { description: opts.description }) }));
      }),
    );
  privilege
    .command('update <privilege>')
    .option('--new-key <key>', 'Rename it')
    .option('--description <text>', 'What it allows')
    .action(
      action(deps, async (ctx, which: string, opts: { newKey?: string; description?: string }) => {
        const fields = { ...(opts.newKey === undefined ? {} : { key: opts.newKey }), ...(opts.description === undefined ? {} : { description: opts.description }) };
        if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change.');
        ctx.io.result(await privileges.update(await ctx.door(), which, fields));
      }),
    );
  privilege.command('delete <privilege>').action(
    action(deps, async (ctx, which: string) => {
      ctx.io.result(await privileges.remove(await ctx.door(), which));
    }),
  );

  const workspace = program.command('workspace').description(`The app's workspaces (its customers' teams).${KEY_NOTE}`);
  workspace
    .command('list')
    .option('--search <text>', 'Only workspaces whose name has this')
    .option('--limit <n>', 'At most this many')
    .option('--after <cursor>', 'The page after this cursor')
    .action(
      action(deps, async (ctx, opts: { search?: string; limit?: string; after?: string }) => {
        ctx.io.result(await workspaces.list(await ctx.door(), opts));
      }),
    );

  // A workspace's deal: its own prices, discounts and limits, and how it pays. Needs billing.deal:manage (Set up
  // deals; an Owner holds it by default) and a recent sign-in, as setting a plan does.
  const deal = workspace.command('deal').description("One workspace's deal: its own prices and discounts on the plan and add-ons, its usage terms, a discount on the whole deal, and whether it pays by invoice");
  const dealOf = async (ctx: Context, wanted: string) => {
    const { c, appId } = await ctx.forApp();
    const found = await workspaces.find({ kind: 'session', c, appId }, wanted);
    return { c, appId, id: found.id };
  };
  deal
    .command('get <workspace>')
    .description("The workspace's deal (null for list prices) and how it pays")
    .action(
      action(deps, async (ctx, wanted: string) => {
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.deal(c, appId, id));
      }),
    );
  deal
    .command('set <workspace>')
    .description(
      'Set the deal from a JSON file: {"plan":"pro","interval":"month","lines":[{"kind":"plan","key":"pro","change":"own_price","value":3900},' +
        '{"kind":"addon","key":"hotline","change":"percent_off","value":50,"months":null}],"usage":[{"metric":"api.calls","included":50000}],' +
        '"discount":{"change":"percent_off","value":10,"months":12},"paysBy":{"method":"invoice","daysUntilDue":30}}. Amounts in minor units; months null = for good',
    )
    .requiredOption('--file <path>', 'The deal, as JSON')
    .action(
      action(deps, async (ctx, wanted: string, opts: { file: string }) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(readFileSync(opts.file, 'utf-8'));
        } catch (error) {
          throw new CliError('invalid', `${opts.file} is not a JSON deal: ${error instanceof Error ? error.message : String(error)}`);
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new CliError('invalid', `${opts.file} holds one JSON object: the deal.`);
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.setDeal(c, appId, id, parsed as Record<string, unknown>));
      }),
    );
  deal
    .command('remove <workspace>')
    .description('Remove the deal: every line at its list price from the next period; the plan and add-ons stay')
    .action(
      action(deps, async (ctx, wanted: string) => {
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.removeDeal(c, appId, id));
      }),
    );

  // The buyer's details for invoices and the invoice bases.
  const details = workspace.command('billing-details').description("One workspace's billing details for invoices: company name, address, VAT number and invoice email");
  details.command('get <workspace>').action(
    action(deps, async (ctx, wanted: string) => {
      const { c, appId, id } = await dealOf(ctx, wanted);
      ctx.io.result(await workspaces.billingDetails(c, appId, id));
    }),
  );
  details
    .command('set <workspace>')
    .description('Set them: they apply from the next invoice; earlier ones keep theirs')
    .option('--name <name>', 'The company name invoices are made out to')
    .option('--address <text>', 'The postal address, one line')
    .option('--tax-id <number>', 'The VAT number')
    .option('--invoice-email <email>', 'Where invoices go')
    .action(
      action(deps, async (ctx, wanted: string, opts: { name?: string; address?: string; taxId?: string; invoiceEmail?: string }) => {
        const fields = { ...(opts.name === undefined ? {} : { name: opts.name }), ...(opts.address === undefined ? {} : { address: opts.address }), ...(opts.taxId === undefined ? {} : { taxId: opts.taxId }), ...(opts.invoiceEmail === undefined ? {} : { invoiceEmail: opts.invoiceEmail }) };
        if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change: give --name, --address, --tax-id or --invoice-email.');
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.setBillingDetails(c, appId, id, fields));
      }),
    );
  const invoice = program.command('invoices').description("A workspace's invoice bases: what each billing period owes, for the app's own invoicing system");
  invoice
    .command('list <workspace>')
    .option('--status <status>', 'open | issued | paid | overdue | given_up | void')
    .action(
      action(deps, async (ctx, wanted: string, opts: { status?: string }) => {
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.invoices(c, appId, id, opts.status));
      }),
    );
  invoice
    .command('issued <workspace> <basis>')
    .description('Report a basis issued by your invoicing system')
    .requiredOption('--number <number>', 'The invoice number')
    .option('--url <url>', 'The https link to its PDF or page')
    .option('--due <date>', 'Its due date (ISO 8601)')
    .action(
      action(deps, async (ctx, wanted: string, basis: string, opts: { number: string; url?: string; due?: string }) => {
        const { c, appId, id } = await dealOf(ctx, wanted);
        ctx.io.result(await workspaces.reportInvoice(c, appId, id, basis, 'issued', { number: opts.number, ...(opts.url === undefined ? {} : { url: opts.url }), ...(opts.due === undefined ? {} : { dueAt: opts.due }) }));
      }),
    );
  invoice.command('paid <workspace> <basis>').description('Report a basis paid').action(
    action(deps, async (ctx, wanted: string, basis: string) => {
      const { c, appId, id } = await dealOf(ctx, wanted);
      ctx.io.result(await workspaces.reportInvoice(c, appId, id, basis, 'paid'));
    }),
  );

  const member = program.command('member').description(`The members of one of the app's workspaces.${KEY_NOTE}`);
  const withWorkspace = (cmd: Command) => cmd.requiredOption('--workspace <id>', 'The workspace (`bridge workspace list` shows them)');
  withWorkspace(member.command('list'))
    .option('--search <text>', 'Only members whose name or email has this')
    .option('--limit <n>', 'At most this many')
    .option('--after <cursor>', 'The page after this cursor')
    .action(
      action(deps, async (ctx, opts: { workspace: string; search?: string; limit?: string; after?: string }) => {
        const { workspace: ws, ...query } = opts;
        ctx.io.result(await members.list(await ctx.door(), ws, query));
      }),
    );
  withWorkspace(member.command('get <member>')).action(
    action(deps, async (ctx, id: string, opts: { workspace: string }) => {
      ctx.io.result(await members.get(await ctx.door(), opts.workspace, id));
    }),
  );
  withWorkspace(member.command('update <member>'))
    .option('--role <role>', 'Give the member this role')
    .option('--disable', 'Stop the member from signing in to this workspace')
    .option('--enable', 'Let the member sign in again')
    .action(
      action(deps, async (ctx, id: string, opts: { workspace: string; role?: string; disable?: boolean; enable?: boolean }) => {
        if (opts.disable && opts.enable) throw new CliError('invalid', '--disable or --enable, not both.');
        const fields = { ...(opts.role === undefined ? {} : { role: opts.role }), ...(opts.disable ? { enabled: false } : opts.enable ? { enabled: true } : {}) };
        if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change: give --role, --disable or --enable.');
        ctx.io.result(await members.update(await ctx.door(), opts.workspace, id, fields));
      }),
    );
  withWorkspace(member.command('remove <member>'))
    .requiredOption('--yes', 'Confirm')
    .action(
      action(deps, async (ctx, id: string, opts: { workspace: string }) => {
        ctx.io.result(await members.remove(await ctx.door(), opts.workspace, id));
      }),
    );

  const invite = program
    .command('invite')
    .description(
      "Invites by email. Without --workspace, into your own workspace on Bridge (the one you signed in to), with your sign-in. " +
        "With --workspace, into one of the app's workspaces, with your sign-in (or as the app's server when BRIDGE_APP_KEY is set). The person gets an email and joins when they accept it.",
    );
  const inWorkspace = (cmd: Command) => cmd.option('--workspace <id>', "One of the app's workspaces (`bridge workspace list` shows them); leave out for your own");
  inWorkspace(invite.command('list').description('The open invites')).action(
    action(deps, async (ctx, opts: { workspace?: string }) => {
      const ws = opts.workspace;
      if (ws === undefined) ctx.io.result(await invites.list(await ctx.client()));
      else ctx.io.result(await appInvites.list(await ctx.door(), ws));
    }),
  );
  inWorkspace(
    invite
      .command('send <email>')
      .description('Email an invite. Sending again to the same address sends a new link, and the old one stops working. An invite lasts 30 days')
      .option('--role <role>', 'The role they join with (a role key, `bridge role list` shows them). Which role is yours to decide: without it the command stops and asks (DECISION_NEEDED). OWNER needs a recent sign-in')
      .option('--first-name <name>', "The person's first name, used when they accept and have none yet")
      .option('--last-name <name>', "The person's last name, used when they accept and have none yet"),
  ).action(
    action(deps, async (ctx, email: string, opts: { workspace?: string; role?: string; firstName?: string; lastName?: string }) => {
      if (opts.role === undefined) await roleDecision(ctx, opts.workspace);
      const fields: InviteFields = {
        email,
        ...(opts.role === undefined ? {} : { role: opts.role }),
        ...(opts.firstName === undefined ? {} : { firstName: opts.firstName }),
        ...(opts.lastName === undefined ? {} : { lastName: opts.lastName }),
      };
      const ws = opts.workspace;
      try {
        if (ws === undefined) ctx.io.result(await invites.send(await ctx.client(), fields));
        else ctx.io.result(await appInvites.send(await ctx.door(), ws, fields));
      } catch (error) {
        withEmailLinksHint(error, ws !== undefined);
      }
    }),
  );
  inWorkspace(invite.command('revoke <invite>').description('Revoke an invite by its id: its link stops working')).action(
    action(deps, async (ctx, id: string, opts: { workspace?: string }) => {
      const ws = opts.workspace;
      if (ws === undefined) ctx.io.result(await invites.revoke(await ctx.client(), id));
      else ctx.io.result(await appInvites.revoke(await ctx.door(), ws, id));
    }),
  );
}
