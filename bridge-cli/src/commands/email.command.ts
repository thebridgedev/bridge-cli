import type { Command } from 'commander';
import { deliveries, suppressions } from '../api/email.js';
import { CliError } from '../core/errors.js';
import { action, type Deps } from './context.js';

/**
 * `bridge email list|unblock`: the emails Bridge sent for the app in the last 90 days and what happened to each, in the words
 * of the dashboard's Sent emails card (Customization › Email), and lifting the block on an address for this app only.
 */

/** Each state in the dashboard's words. */
export const STATUS: Readonly<Record<string, string>> = {
  accepted: 'Sending',
  sent: 'Sending',
  delayed: 'Delayed',
  delivered: 'Delivered',
  bounced: 'Bounced',
  suppressed: 'Blocked',
  complained: 'Marked as spam',
  rejected: 'Failed',
  failed: 'Failed',
};

export function registerEmailCommands(program: Command, deps: Deps): void {
  const email = program.command('email').description("The app's sent emails: which were sent and whether they arrived, the last 90 days");
  email
    .command('list')
    .description('Sent emails, newest first, with their status and, for a problem, the reason')
    .option('--to <address>', 'Only emails to addresses starting with this, such as anna@')
    .option('--problems', 'Only emails that bounced, were blocked, marked as spam or failed')
    .option('--limit <n>', 'At most this many (default 20, at most 100)', (value) => Number.parseInt(value, 10))
    .action(
      action(deps, async (ctx, opts: { to?: string; problems?: boolean; limit?: number }) => {
        const { c, appId } = await ctx.forApp();
        const limit = Math.min(opts.limit !== undefined && opts.limit > 0 ? opts.limit : 20, 100);
        const found = await deliveries.list(c, appId, { limit, ...(opts.to === undefined ? {} : { to: opts.to }), ...(opts.problems === true ? { problems: true } : {}) });
        ctx.io.result({
          emails: found.map((each) => ({
            id: each.id,
            to: each.to,
            subject: each.subject,
            template: each.template,
            status: STATUS[each.state] ?? each.state,
            reason: each.explained,
            from: `${each.from.name} <${each.from.address}>`,
            sentAt: each.createdAt,
          })),
        });
      }),
    );
  email
    .command('unblock <address>')
    .description('Lift the block on an address that bounced or marked an email as spam, for this app only. Only if you know the address works now')
    .action(
      action(deps, async (ctx, address: string) => {
        if (!address.includes('@')) throw new CliError('invalid', 'Give the email address to unblock, such as anna@acme.com.');
        const { c, appId } = await ctx.forApp();
        const lifted = await suppressions.lift(c, appId, address);
        ctx.io.result({ unblocked: lifted.lifted, next: 'Bridge sends this address email again. If it bounces again, it is blocked again.' });
      }),
    );
}
