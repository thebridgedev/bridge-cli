import { readFile } from 'node:fs/promises';
import { InvalidArgumentError, type Command } from 'commander';
import { plans, type Limit, type Plan, type PlanFields, type Price } from '../api/billing.js';
import type { BridgeClient } from '../client.js';
import { CliError, decisionNeeded, type DecisionField } from '../core/errors.js';
import { attachUsage, parseCurrencyInterval, parseFeature, parseLimit, parsePrice, parseUsagePrice } from '../money.js';
import { action, collect, type Deps } from './context.js';

const PRICE_HELP = 'A price, "<amount> <CURRENCY>/<interval>" such as "19.99 EUR/month"; repeat for several';
const USAGE_HELP = 'A per-unit usage price, "<metric> <amount per unit> <CURRENCY>/<interval> [included <n>]" such as "api.calls 0.002 EUR/month included 10000"; repeat for several';

function trialDays(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 730) throw new InvalidArgumentError('A whole number of days from 1 to 730.');
  return n;
}

interface DocumentOptions {
  name?: string;
  description?: string;
  price?: string[];
  usagePrice?: string[];
  feature?: string[];
  limit?: string[];
  trialDays?: number;
  cardRequired?: boolean;
  trial?: boolean;
}

/** The plan fields the options give. Prices, features and limits are whole lists: given, they replace the plan's. */
function planFields(opts: DocumentOptions): PlanFields {
  const fields: PlanFields = {};
  if (opts.name !== undefined) fields.name = opts.name;
  if (opts.description !== undefined) fields.description = opts.description;
  if (opts.price !== undefined) fields.prices = attachUsage(opts.price.map(parsePrice), (opts.usagePrice ?? []).map(parseUsagePrice));
  else if (opts.usagePrice !== undefined) throw new CliError('invalid', 'A usage price goes on a price: give the plan\'s prices with --price too, or use `bridge plan usage-price set`.');
  if (opts.feature !== undefined) fields.features = opts.feature.map(parseFeature);
  if (opts.limit !== undefined) fields.limits = opts.limit.map(parseLimit);
  if (opts.trial === false) fields.trial = null;
  else if (opts.trialDays !== undefined) fields.trial = { days: opts.trialDays, cardRequired: opts.cardRequired ?? false };
  else if (opts.cardRequired !== undefined) throw new CliError('invalid', '--card-required goes with --trial-days.');
  return fields;
}

/**
 * Gives every limit its policy: the one written with it, else the one the plan's limit on that metric has, else hard.
 * Billing reads a missing policy as hard, so leaving it out would turn a metered limit into a hard stop. A hard limit on
 * a metric the plan charges per unit is refused here, before anything is written, as Billing would refuse it.
 */
function withPolicies(key: string, limits: readonly Limit[], had: readonly Limit[], prices: readonly Price[]): Limit[] {
  return limits.map((given) => {
    const policy = given.policy ?? had.find((each) => each.metric === given.metric)?.policy ?? 'hard';
    const charged = prices.some((price) => (price.usage ?? []).some((each) => each.metric === given.metric));
    if (policy === 'hard' && given.limit !== null && charged) {
      throw new CliError('invalid', `${key} charges per unit of ${given.metric}, so its limit is metered, not a hard stop.`, {
        hint: `Make the limit metered (\`bridge plan limit set ${key} ${given.metric}=${String(given.limit)} --metered\`, or "${given.metric}=${String(given.limit)} metered" in --limit), or remove the usage price first.`,
      });
    }
    return { ...given, policy };
  });
}

const PRICE_FLAG = '--price "<amount> <CURRENCY>/<interval>"';

/**
 * What the developer has not decided for a new plan: its price (amount, interval, currency) and whether it has a free
 * trial. A free plan (every price 0) needs no trial decision. Nothing is guessed.
 */
function missingDecisions(opts: DocumentOptions): DecisionField[] {
  const missing: DecisionField[] = [];
  const amounts = (opts.price ?? []).map((text) => parsePrice(text).amount);
  const paidOrUnknown = amounts.length === 0 || amounts.some((amount) => amount > 0);
  if (amounts.length === 0) {
    missing.push(
      { name: 'amount', question: 'What does this plan cost per billing period? (0 for a free or contact-sales plan)', type: 'number', flag: PRICE_FLAG },
      { name: 'interval', question: 'Is it billed monthly, yearly, weekly or daily?', type: 'enum', options: ['day', 'week', 'month', 'year'], flag: PRICE_FLAG },
      { name: 'currency', question: 'In which currency is it charged? (ISO code, e.g. USD, EUR, SEK)', type: 'string', flag: PRICE_FLAG },
    );
  }
  const trialDecided = opts.trial !== undefined || opts.trialDays !== undefined;
  if (paidOrUnknown && !trialDecided) missing.push({ name: 'trial', question: 'Is there a free trial on this plan?', type: 'boolean', flag: '--trial --trial-days <n> | --no-trial' });
  if (opts.trial === true && opts.trialDays === undefined) missing.push({ name: 'trialDays', question: 'How many days does the free trial last?', type: 'number', flag: '--trial-days <n>' });
  return missing;
}

const withDocumentOptions = (cmd: Command) =>
  cmd
    .option('--description <text>', 'What the plan is for')
    .option('--price <price>', PRICE_HELP, collect)
    .option('--usage-price <usage>', USAGE_HELP, collect)
    .option('--feature <feature>', 'A feature the plan includes, "<key>" or "<key>=<name>"; repeat for several', collect)
    .option('--limit <limit>', 'A limit, "<metric>=<n>" or "<metric>=unlimited", then optionally "metered" or "hard" ("api.calls=10000 metered"). Without it a limit the plan has keeps its policy and a new one is hard; repeat for several', collect)
    .option('--trial-days <days>', 'A free trial of this many days', trialDays)
    .option('--card-required', 'The trial asks for a card up front');

/** Reads the plan, changes it, writes the changed fields back. */
async function change(c: BridgeClient, appId: string, key: string, fn: (plan: Plan) => PlanFields): Promise<Plan> {
  const plan = await plans.get(c, appId, key);
  return plans.update(c, appId, key, fn(plan));
}

/** The limits of the plan, or none when the app has no plan of that key yet. */
async function existingLimits(c: BridgeClient, appId: string, key: string): Promise<Limit[]> {
  try {
    return (await plans.get(c, appId, key)).limits ?? [];
  } catch (error) {
    if (error instanceof CliError && error.kind === 'not-found') return [];
    throw error;
  }
}

const priceId = (price: Pick<Price, 'currency' | 'interval'>) => `${price.currency}/${price.interval ?? 'once'}`;

export function registerPlanCommands(program: Command, deps: Deps): void {
  const plan = program.command('plan').description('Plans: their prices, trials, usage prices, features and limits. How plans, limits, the server key and the code fit together: `bridge guide billing`');

  plan
    .command('list')
    .description('The app\'s plans')
    .option('--archived', 'Include archived plans')
    .action(
      action(deps, async (ctx, opts: { archived?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await plans.list(c, appId, opts.archived === true));
      }),
    );

  plan
    .command('get <key>')
    .description('One plan')
    .action(
      action(deps, async (ctx, key: string) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await plans.get(c, appId, key));
      }),
    );

  withDocumentOptions(
    plan
      .command('create <key>')
      .description('Create a plan. The price and whether it has a trial are yours to decide: without them the command stops and asks (DECISION_NEEDED). The app\'s server then holds each limit and usage price on every path that creates the thing, with a key holding billing.usage:write. How plans, limits, the server key and the code fit together: `bridge guide billing`')
      .requiredOption('--name <name>', 'The plan\'s name')
      .option('--trial', 'The plan has a free trial (with --trial-days)')
      .option('--no-trial', 'The plan has no free trial. One of --trial / --no-trial is needed when a price is above 0'),
  ).action(
    action(deps, async (ctx, key: string, opts: DocumentOptions) => {
      const fields = planFields(opts);
      const missing = missingDecisions(opts);
      if (missing.length > 0) {
        throw decisionNeeded('bridge plan create', missing, opts.price === undefined ? 'The currency and the trial are not needed if the price is 0.' : undefined);
      }
      if (fields.limits !== undefined) fields.limits = withPolicies(key, fields.limits, [], fields.prices ?? []);
      const { c, appId } = await ctx.forApp();
      ctx.io.result(await plans.create(c, appId, { ...fields, key, name: opts.name as string }));
    }),
  );

  withDocumentOptions(
    plan
      .command('update <key>')
      .description('Change a plan. Lists given (--price, --feature, --limit) replace the plan\'s; the sub-commands change one entry')
      .option('--name <name>', 'The plan\'s name')
      .option('--no-trial', 'Remove the trial'),
  ).action(
    action(deps, async (ctx, key: string, opts: DocumentOptions) => {
      const fields = planFields(opts);
      if (Object.keys(fields).length === 0) throw new CliError('invalid', 'Nothing to change.');
      const { c, appId } = await ctx.forApp();
      if (fields.limits !== undefined) {
        const had = await plans.get(c, appId, key);
        fields.limits = withPolicies(key, fields.limits, had.limits ?? [], fields.prices ?? had.prices ?? []);
      }
      ctx.io.result(await plans.update(c, appId, key, fields));
    }),
  );

  plan
    .command('apply <file>')
    .description('Create or replace a plan from a JSON file: { "key", "name", "prices", "features", "limits", "trial" }')
    .action(
      action(deps, async (ctx, file: string) => {
        let document: PlanFields;
        try {
          document = JSON.parse(await readFile(file, 'utf8')) as PlanFields;
        } catch (error) {
          throw new CliError('invalid', `Could not read ${file} as JSON: ${error instanceof Error ? error.message : String(error)}`);
        }
        if (typeof document.key !== 'string' || document.key === '') throw new CliError('invalid', `${file} names no plan "key".`);
        const { key, ...rest } = document;
        const { c, appId } = await ctx.forApp();
        if (Array.isArray(rest.limits)) {
          // A limit with no policy in the file keeps the one the plan has, if the plan exists; a new limit is hard.
          const had = rest.limits.every((each) => each.policy !== undefined) ? [] : await existingLimits(c, appId, key);
          rest.limits = withPolicies(key, rest.limits, had, rest.prices ?? []);
        }
        ctx.io.result(await plans.replace(c, appId, key, rest));
      }),
    );

  plan
    .command('archive <key>')
    .description('Stop offering a plan: workspaces on it keep it, nobody new can choose it')
    .option('--undo', 'Offer it again')
    .action(
      action(deps, async (ctx, key: string, opts: { undo?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await plans.archive(c, appId, key, opts.undo !== true));
      }),
    );

  plan
    .command('delete <key>')
    .description('Delete a plan no workspace is on')
    .option('--dry-run', 'Only say whether it can be deleted')
    .action(
      action(deps, async (ctx, key: string, opts: { dryRun?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        const preview = await plans.deletionPreview(c, appId, key);
        if (opts.dryRun) return ctx.io.result(preview);
        if (!preview.deletable) {
          throw new CliError('conflict', `${String(preview.holders)} workspace(s) are on ${key}, so it cannot be deleted.`, {
            hint: `Archive it instead: \`bridge plan archive ${key}\`.`,
          });
        }
        ctx.io.result(await plans.remove(c, appId, key));
      }),
    );

  const price = plan.command('price').description('One price of a plan, by currency and interval');
  price
    .command('set <plan> <price>')
    .description('Add a price, or change the one in its currency and interval ("19.99 EUR/month")')
    .action(
      action(deps, async (ctx, key: string, text: string) => {
        const given = parsePrice(text);
        const { c, appId } = await ctx.forApp();
        ctx.io.result(
          await change(c, appId, key, (p) => {
            const kept = (p.prices ?? []).find((each) => priceId(each) === priceId(given));
            const next = { ...given, ...(kept?.usage === undefined ? {} : { usage: kept.usage }) };
            return { prices: [...(p.prices ?? []).filter((each) => priceId(each) !== priceId(given)), next] };
          }),
        );
      }),
    );
  price
    .command('remove <plan> <currency-interval>')
    .description('Remove the price in a currency and interval ("EUR/month")')
    .action(
      action(deps, async (ctx, key: string, text: string) => {
        const target = priceId(parseCurrencyInterval(text));
        const { c, appId } = await ctx.forApp();
        ctx.io.result(
          await change(c, appId, key, (p) => {
            if (!(p.prices ?? []).some((each) => priceId(each) === target)) throw new CliError('not-found', `${key} has no ${text} price.`);
            return { prices: (p.prices ?? []).filter((each) => priceId(each) !== target) };
          }),
        );
      }),
    );

  const usage = plan.command('usage-price').description('Per-unit usage prices on a plan\'s prices. How plans, limits, the server key and the code fit together: `bridge guide billing`');
  usage
    .command('set <plan> <usage>')
    .description('Add or change a usage price ("api.calls 0.002 EUR/month included 10000"). It never refuses; the server still holds each unit so it is counted, with a key holding billing.usage:write. How plans, limits, the server key and the code fit together: `bridge guide billing`')
    .action(
      action(deps, async (ctx, key: string, text: string) => {
        const given = parseUsagePrice(text);
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await change(c, appId, key, (p) => ({ prices: attachUsage(p.prices ?? [], [given]) })));
      }),
    );
  usage
    .command('remove <plan> <metric>')
    .description('Remove the usage price on a metric from every price of the plan')
    .action(
      action(deps, async (ctx, key: string, metric: string) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(
          await change(c, appId, key, (p) => ({
            prices: (p.prices ?? []).map(({ usage: list, ...rest }) => {
              const left = (list ?? []).filter((each) => each.metric !== metric);
              return left.length === 0 ? rest : { ...rest, usage: left };
            }),
          })),
        );
      }),
    );

  const feature = plan.command('feature').description('The features a plan includes');
  feature
    .command('add <plan> <feature>')
    .description('Include a feature ("<key>" or "<key>=<name>"), or rename one the plan has')
    .action(
      action(deps, async (ctx, key: string, text: string) => {
        const given = parseFeature(text);
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await change(c, appId, key, (p) => ({ features: [...(p.features ?? []).filter((each) => each.key !== given.key), given] })));
      }),
    );
  feature
    .command('remove <plan> <feature>')
    .description('Stop including a feature')
    .action(
      action(deps, async (ctx, key: string, featureKey: string) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await change(c, appId, key, (p) => ({ features: (p.features ?? []).filter((each) => each.key !== featureKey) })));
      }),
    );

  const limit = plan.command('limit').description('How much of a metric a plan allows. How plans, limits, the server key and the code fit together: `bridge guide billing`');
  limit
    .command('set <plan> <limit>')
    .description('Set a limit ("api.calls=10000" or "seats=unlimited"). A limit the plan has keeps its policy unless --metered or --hard; a new one is hard unless --metered. The server enforces it on every path that creates the thing, with a key holding billing.usage:write. How plans, limits, the server key and the code fit together: `bridge guide billing`')
    .option('--metered', 'Allow use past the limit and bill each unit above it by the plan\'s usage price on the metric (`bridge plan usage-price set`)')
    .option('--hard', 'Refuse use at the limit (switches a metered limit back to a hard stop)')
    .action(
      action(deps, async (ctx, key: string, text: string, opts: { metered?: boolean; hard?: boolean }) => {
        const given = parseLimit(text);
        const flag: Limit['policy'] = opts.metered === true ? 'metered' : opts.hard === true ? 'hard' : undefined;
        if (opts.metered === true && opts.hard === true) throw new CliError('invalid', 'A limit is --metered or --hard, not both.');
        if (flag !== undefined && given.policy !== undefined && flag !== given.policy) throw new CliError('invalid', `--${flag} and "${given.policy}" in ${text} disagree.`);
        const asked = { ...given, ...(flag === undefined ? {} : { policy: flag }) };
        const { c, appId } = await ctx.forApp();
        ctx.io.result(
          await change(c, appId, key, (p) => {
            const [next] = withPolicies(key, [asked], p.limits ?? [], p.prices ?? []) as [Limit];
            return { limits: [...(p.limits ?? []).filter((each) => each.metric !== given.metric), next] };
          }),
        );
      }),
    );
  limit
    .command('remove <plan> <metric>')
    .description('Remove a limit')
    .action(
      action(deps, async (ctx, key: string, metric: string) => {
        const { c, appId } = await ctx.forApp();
        ctx.io.result(await change(c, appId, key, (p) => ({ limits: (p.limits ?? []).filter((each) => each.metric !== metric) })));
      }),
    );
}
