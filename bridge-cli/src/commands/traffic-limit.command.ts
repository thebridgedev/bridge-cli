import type { Command } from 'commander';
import { checkPerMinute, trafficLimits, type OperatorApp } from '../api/traffic-limits.js';
import { action, type Deps } from './context.js';

/** What an app's limit is, in words. */
const limitText = (app: OperatorApp): string =>
  app.trafficLimit === null ? `${app.name} (${app.id}) has the plan's traffic limit.` : `${app.name} (${app.id}) is limited to ${app.trafficLimit.toLocaleString('en-GB')} requests a minute.`;

/**
 * `bridge app traffic-limit`: an app's own traffic limit, requests per minute for the whole app. For Bridge's
 * operators, on any customer's app; anyone else is told it is theirs only.
 */
export function registerTrafficLimitCommands(app: Command, deps: Deps): void {
  const limit = app
    .command('traffic-limit')
    .description("An app's own traffic limit in requests per minute, instead of its plan's. Bridge's operators only");

  limit
    .command('set <appId> <perMinute>')
    .description('Set the app\'s traffic limit: a whole number of requests per minute, from 1 to 10,000,000')
    .action(
      action(deps, async (ctx, appId: string, perMinute: string) => {
        const value = checkPerMinute(perMinute);
        const c = await ctx.client();
        const changed = await trafficLimits.set(c, appId, value);
        ctx.io.info(limitText(changed));
        ctx.io.result(changed);
      }),
    );

  limit
    .command('clear <appId>')
    .description('Clear the app\'s own traffic limit: its plan\'s applies again')
    .action(
      action(deps, async (ctx, appId: string) => {
        const c = await ctx.client();
        const changed = await trafficLimits.clear(c, appId);
        ctx.io.info(limitText(changed));
        ctx.io.result(changed);
      }),
    );

  limit
    .command('list')
    .description('The apps a workspace owns, with their own traffic limits (null: the plan\'s)')
    .requiredOption('--workspace <id>', 'The workspace that owns the apps')
    .action(
      action(deps, async (ctx, opts: { workspace: string }) => {
        const c = await ctx.client();
        ctx.io.result(await trafficLimits.list(c, opts.workspace));
      }),
    );
}
