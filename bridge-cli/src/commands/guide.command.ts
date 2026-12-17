import type { Command } from 'commander';
import { CliError } from '../core/errors.js';
import { call } from '../core/http.js';
import { CURRENT_TAG, DEFAULT_REGISTRY, folderOf, GUIDE_FRAMEWORKS, installedVersion, isGuideFramework, newestVersion, npmNameOf, olderThan, parseAbout, pickLine, type About, type GuideFramework, type LinePick } from '../core/guide-lines.js';
import { action, type Context, type Deps } from './context.js';

/**
 * The integration guides: what to read before wiring Bridge into app code. They live in one public place, the `guides`
 * branch of the bridge-cli repository (only guides, one folder per major version), and are read from there live, the
 * way Bridge's MCP server reads them, so the CLI and the assistant never differ and a guide fix needs no release.
 * `bridge guide` prints the master prompt; `bridge guide <topic>` one guide; the journeys (`add-login`, `add-paid-plan`,
 * `add-feature-flag`, `add-teams`, `go-live`, `verify-setup`, `whats-wrong`) the same instructions the assistant's
 * commands give, from a terminal.
 *
 * A framework's guide is the one of the project's version line, picked as Bridge's MCP server picks it: the
 * installed package's major (from the project's package.json), else the line npm's `alpha` tag points to. Each line's
 * package folder has an about.json that says the topics it has and the version a topic needs; which packages exist comes
 * from there and from npm, never from a list here. The frozen 0.x line keeps its guides in each plugin's repository on
 * `main`. There is no local copy: without the network, Bridge itself cannot be used either, and the CLI says plainly that
 * the guides could not be reached.
 */

const DEFAULT_BASE = 'https://raw.githubusercontent.com/thebridgedev';
/** Where the guides are read from: `BRIDGE_GUIDES_BASE_URL` (a copy laid out as GitHub's raw files, `<repo>/<branch>/<path>`), else GitHub. */
const baseOf = (ctx: Context): string => {
  const given = ctx.deps.env['BRIDGE_GUIDES_BASE_URL']?.trim();
  return given === undefined || given === '' ? DEFAULT_BASE : given.replace(/\/+$/, '');
};
/** The shared guides (`prompts/`): the 1.0 line's, the `guides` branch of the bridge-cli repository, folder `v1`. */
export const GUIDES = 'bridge-cli/guides/v1';
const guideUrl = (ctx: Context, path: string): string => `${baseOf(ctx)}/${GUIDES}/${path}`;
/** A file of a framework's package on a line: `bridge-cli/guides/v<line>/<folder>/`, or the plugin's own `main` for the frozen 0.x line. */
const lineUrl = (ctx: Context, pick: LinePick, path: string): string =>
  pick.line === 0 && pick.framework !== 'javascript' ? `${baseOf(ctx)}/${folderOf(pick.framework)}/main/${path}` : `${baseOf(ctx)}/bridge-cli/guides/v${String(Math.max(pick.line, 1))}/${folderOf(pick.framework)}/${path}`;
const ALL_FRAMEWORKS: readonly string[] = GUIDE_FRAMEWORKS;
/** A feature a framework has a guide for, and the files that may hold it, in order. */
const FEATURES: Record<string, readonly string[]> = {
  integration: ['mcp/integration-prompt.md'],
  auth: ['mcp/sdk-auth-prompt.md', 'mcp/auth-prompt.md'],
  'sdk-auth': ['mcp/sdk-auth-prompt.md'],
  'feature-flags': ['mcp/feature-flags-prompt.md'],
  billing: ['mcp/billing-prompt.md'],
  team: ['mcp/team-prompt.md'],
  branding: ['mcp/branding-prompt.md'],
  server: ['mcp/server-prompt.md'],
};
/** The guides every framework shares, in the guides' `prompts` folder. */
const MASTERS: Record<string, string> = {
  master: 'prompts/auth-master-integration-prompt.md',
  'flags-master': 'prompts/flags/master.md',
  'billing-master': 'prompts/billing/master.md',
  mechanisms: 'prompts/mechanisms.md',
  orientation: 'prompts/orientation.md',
  'fit-together': 'prompts/fit-together.md',
  'integration-success': 'prompts/integration-success.md',
  'mcp-and-cli': 'prompts/mcp-and-cli.md',
};
const DECISIONS = ['login', 'teams', 'roles', 'payments', 'feature-control', 'look-and-feel', 'going-live'] as const;
/** The master that stands in for a decision guide not written yet. */
const STAND_IN: Record<string, string | undefined> = { login: 'master', payments: 'billing-master', 'feature-control': 'flags-master' };

interface Journey {
  readonly name: string;
  readonly decision: (typeof DECISIONS)[number] | null;
  readonly feature: string | null;
  readonly steps: readonly string[];
}

const JOURNEYS: readonly Journey[] = [
  {
    name: 'add-login',
    decision: 'login',
    feature: 'auth',
    steps: [
      'Goal: users can sign up and sign in to this app through the Bridge.',
      "Sign-in happens inside the app, on its own `/auth` pages, styled to match it. Install the 1.0 plugin from the `alpha` tag; its one setting is the app's issuer.",
      "Hook the project up: `bridge app setup --url <dev address>` writes the issuer into `.env` and adds the address as a browser origin and `<address>/auth` as the email-links address. Production addresses: `bridge app address add <url> --use browser-origin` and `bridge app address add <url>/auth --use email-links`.",
      'Ask the developer which sign-in methods they want (password, magic link, passkeys, Google, LinkedIn, Microsoft, GitHub, Facebook, Apple) before changing any: `bridge auth methods enable|disable <method>`. A social provider needs its client ID and secret first, and they never go through you: never ask for them, and never run `bridge auth providers set` or `setup_social_provider` with them. Ask the developer to paste them into the dashboard (Authentication > Login, the provider\'s card) or to run `bridge auth providers set <provider> --client-id <id> --client-secret <secret> --enable` in their own terminal; either shows the return address to register with the provider, and `bridge auth providers list` shows it too. In that command Microsoft also takes `--who-can-sign-in any|work|personal|directory`; in the Entra admin center the redirect URI is platform Web and the secret is its Value, not its ID. Apple takes `--client-id <Services ID> --team-id <id> --key-id <id> --private-key-file <AuthKey.p8>` instead of a secret, and the developer registers the app sender in Apple\'s Sign in with Apple for Email Communication. The developer then clicks Test in the provider\'s dashboard panel. Password rules are presets or custom rules (`bridge auth password-policy --preset recommended`); token lifetimes are `bridge auth token-lifetime`.',
      'When it is built, tell the developer where to sign up and sign in (`/auth/signup`, then the email link). If they report a step failing, `bridge event auth-attempts --user <their email>` names the reason and the fix.',
    ],
  },
  {
    name: 'add-paid-plan',
    decision: 'payments',
    feature: 'billing',
    steps: [
      'Goal: a customer can pick a paid plan and pay for it.',
      'Plan names, prices, trials and limits are product decisions: ask the developer, then `bridge plan create <key> --name <name> --price "<amount> <CURRENCY>/<interval>" --trial-days <n>` (or `--no-trial`).',
      'Check payments with `bridge stripe status`; `bridge stripe connect` connects Stripe in test mode.',
    ],
  },
  {
    name: 'add-feature-flag',
    decision: 'feature-control',
    feature: 'feature-flags',
    steps: [
      'Goal: a feature in the app is controlled by a Bridge flag.',
      "Who should see the feature (everyone, a share, a plan, named workspaces) is the developer's call: ask, then `bridge flag create <key> --when \"<attribute> <operator> <value>\"`.",
      'Read the flag in the app with the SDK surface the guide names, never by hand against SDK internals.',
    ],
  },
  {
    name: 'add-teams',
    decision: 'teams',
    feature: 'team',
    steps: [
      'Goal: a customer can invite teammates into their workspace, each with a role.',
      'Which roles exist and what each may do are product decisions: ask the developer, then `bridge role create <key> --name <name> --privilege <p>`.',
      "Invites are emailed to the app's email-links address: check `bridge app address list` has one.",
      'Wire the team UI with the SDK surface the per-framework team guide names.',
    ],
  },
  {
    name: 'go-live',
    decision: 'going-live',
    feature: null,
    steps: [
      'Goal: nothing on the readiness checklist blocks real users.',
      'Start from `bridge setup status`. Take each item in turn with the developer: production addresses (`bridge app address list`, `bridge app address add`), the email sender (`bridge setup communication`), live Stripe keys (`bridge stripe connect --live`).',
    ],
  },
  {
    name: 'verify-setup',
    decision: null,
    feature: null,
    steps: [
      'Goal: evidence that sign-in works end to end, not an opinion.',
      "1. `bridge doctor` compares the project's Bridge settings with the app and names every difference with its fix; fix each.",
      "2. `bridge app address list` shows the app's browser origin and email-links address; `bridge setup status` the readiness checklist.",
      '3. Ask the developer to sign up and sign in themselves in the running app (sign-up, the email link, sign-in, sign-out). If a step fails, `bridge event auth-attempts --user <their email>` gives the reason and the fix.',
    ],
  },
  {
    name: 'whats-wrong',
    decision: null,
    feature: null,
    steps: ['Goal: the reason for the failure and its fix, from evidence.', '`bridge event list --since 24h` shows what happened; `bridge event auth-attempts --user <email>` one person\'s sign-ins; `bridge doctor` the project against the app; `bridge auth config` how sign-in is set up.'],
  },
];

const QUESTIONS = "Product questions (what to charge, who may do what, what a plan includes, what users see) belong to the developer: ask them and wait. Mechanics (which command, which SDK surface, which setting) you decide, following the guide, and state the reason in one line.";

async function read(ctx: Context, url: string): Promise<string | null> {
  try {
    const body: unknown = (await call<unknown>(ctx.deps.fetch, { method: 'GET', url, headers: { accept: 'text/plain' } })).body;
    return typeof body === 'string' ? body : JSON.stringify(body);
  } catch (error) {
    if (error instanceof CliError && error.kind === 'not-found') return null;
    const hint = "The guides are read live from Bridge's public guides (https://github.com/thebridgedev/bridge-cli/tree/guides), so they need the network, as Bridge itself does. Retry when you are online.";
    const reason = error instanceof Error ? error.message : String(error);
    const message = `Bridge's guides could not be reached (${url}): ${reason}`;
    if (error instanceof CliError) throw new CliError(error.kind, message, { ...(error.status === undefined ? {} : { status: error.status }), hint });
    throw new CliError('unavailable', message, { hint });
  }
}

/** Where a framework guide command looks for the project, and the version it was told. */
export interface ProjectOptions {
  readonly project?: string;
  readonly installed?: string;
  /** The line a fresh project gets, whatever the current folder has installed. */
  readonly fresh?: boolean;
}

/** A framework's guide, with the line it is for. */
interface FrameworkGuide {
  readonly text: string | null;
  readonly pick: LinePick;
}

/** The about.json of a line of a framework's package, or null when there is none. */
async function readAbout(ctx: Context, framework: GuideFramework, line: number): Promise<About | null> {
  const text = await read(ctx, `${baseOf(ctx)}/bridge-cli/guides/v${String(line)}/${folderOf(framework)}/about.json`);
  return text === null ? null : parseAbout(text);
}

/** The line of a framework's package for the project: its installed version (`--installed`, else package.json), else npm's current tag. */
export async function lineFor(ctx: Context, framework: GuideFramework, options: ProjectOptions): Promise<LinePick> {
  const installed = options.fresh === true ? null : options.installed?.trim() || (await installedVersion(options.project ?? process.cwd(), npmNameOf(framework)));
  const registry = ctx.deps.updates?.registry ?? DEFAULT_REGISTRY;
  return pickLine(framework, installed || null, () => newestVersion(ctx.deps.fetch, registry, npmNameOf(framework)), (line) => readAbout(ctx, framework, line));
}

/** The topic of a feature in about.json. */
const topicOf = (feature: string): string => (feature === 'sdk-auth' ? 'auth' : feature);

/** A framework's guide on the project's line, or null text when that line has no such guide. A guide that needs a newer package says to upgrade first. */
async function frameworkGuide(ctx: Context, framework: string, feature: string, options: ProjectOptions = {}): Promise<FrameworkGuide> {
  if (!isGuideFramework(framework)) throw new CliError('invalid', `${framework} is not a framework Bridge has a package for: ${ALL_FRAMEWORKS.join(', ')}.`);
  const pick = await lineFor(ctx, framework, options);
  const topic = topicOf(feature);
  const needs = pick.about?.minVersion[topic];
  if (needs !== undefined && pick.installed !== null && olderThan(pick.installed, needs)) {
    throw new CliError('invalid', `The ${topic} guide for ${pick.package} needs ${needs} or later, and the project has ${pick.installed}.`, {
      hint: `Upgrade first: install ${pick.package}@${pick.tag} with the project's package manager, then read the guide again.`,
    });
  }
  if (pick.about !== null && pick.about.topics.length > 0 && !pick.about.topics.includes(topic)) return { text: null, pick };
  for (const path of FEATURES[feature] ?? []) {
    const found = await read(ctx, lineUrl(ctx, pick, path));
    if (found !== null) return { text: found, pick };
  }
  return { text: null, pick };
}

/** What a framework guide's JSON envelope says of its line, and the note for the frozen 0.x line. */
function lineFacts(pick: LinePick): Record<string, unknown> {
  return {
    package: pick.package,
    line: pick.line,
    version: pick.version,
    ...(pick.installed === null ? { install: `${pick.package}@${pick.tag}` } : {}),
    ...(pick.line === 0 ? { note: zeroNote(pick) } : {}),
  };
}
const zeroNote = (pick: LinePick): string =>
  `This is the frozen 0.x guide, for the 0.x package installed. The 0.x packages talk to the old Bridge API, not this Bridge: to use this Bridge, install ${npmNameOf(pick.framework)}@${CURRENT_TAG} and read the guide again.`;

async function master(ctx: Context, topic: string): Promise<string> {
  const path = MASTERS[topic] as string;
  return (await read(ctx, guideUrl(ctx, path))) ?? `# The ${topic} guide is unavailable\n\nNo file at ${guideUrl(ctx, path)}.`;
}

async function decisionGuide(ctx: Context, domain: string): Promise<string> {
  const found = await read(ctx, guideUrl(ctx, `prompts/decisions/${domain}.md`));
  if (found !== null) return found;
  const standIn = STAND_IN[domain];
  const note = `# Decision guide: ${domain}: not written yet\n\nIt will appear here without a CLI change.\n\nTake every product decision to the developer rather than choosing for them.`;
  return standIn === undefined ? note : `${note}\n\nUntil then, the closest guide is the ${standIn} master:\n\n---\n\n${await master(ctx, standIn)}`;
}

export function registerGuideCommands(program: Command, deps: Deps): void {
  const emit = (ctx: Context, topic: string, markdown: string, given: boolean | undefined, facts: Record<string, unknown> = {}): void => {
    // `--json` is on `guide` and on each guide: whichever was typed.
    const json = given ?? (ctx.options as { json?: boolean }).json;
    if (json) ctx.io.result({ topic, markdown, ...facts });
    else {
      if (typeof facts['note'] === 'string') ctx.io.info(facts['note']);
      ctx.io.text(markdown);
    }
  };
  const projectOptions = (command: Command): Command =>
    command
      .option('--project <dir>', "The project's folder: its package.json says which version of the package it has (default: the current folder)")
      .option('--installed <version>', "The package version the project has, instead of reading its package.json");
  const guide = program
    .command('guide')
    .description('Integration guides: run with no arguments for the master integration prompt')
    .option('--json', 'Give a JSON envelope instead of the markdown')
    .allowExcessArguments(false)
    .action(action(deps, async (ctx, opts: { json?: boolean }) => emit(ctx, 'master', await master(ctx, 'master'), opts.json)));

  guide
    .command('list')
    .description('The guides there are, and for each framework its package, version line and topics')
    .action(
      action(deps, async (ctx) => {
        const coverage = await read(ctx, guideUrl(ctx, 'prompts/guide-coverage.json'));
        let covered: Record<string, unknown> = {};
        try {
          const parsed = coverage === null ? null : (JSON.parse(coverage) as { frameworks?: unknown }).frameworks;
          if (parsed !== null && typeof parsed === 'object') covered = parsed as Record<string, unknown>;
        } catch {
          covered = {};
        }
        // Which packages exist and what each line covers: the line a fresh project gets, from npm and its about.json.
        const packages: Record<string, unknown> = {};
        for (const framework of GUIDE_FRAMEWORKS) {
          const pick = await lineFor(ctx, framework, { fresh: true });
          packages[framework] = { package: pick.package, line: pick.line, version: pick.version, topics: pick.about?.topics ?? covered[framework] ?? null };
        }
        ctx.io.result({
          journeys: JOURNEYS.map((each) => each.name),
          decisions: DECISIONS,
          shared: Object.keys(MASTERS),
          features: Object.keys(FEATURES),
          frameworks: packages,
        });
      }),
    );

  for (const topic of ['flags', 'billing'] as const) {
    projectOptions(
      guide
        .command(topic)
        .description(`The ${topic === 'flags' ? 'feature flags' : 'billing'} integration prompt (with --framework, that framework's guide for the project's version)`)
        .option('--framework <name>', `One of: ${ALL_FRAMEWORKS.join(', ')}`)
        .option('--json', 'Give a JSON envelope instead of the markdown'),
    ).action(
      action(deps, async (ctx, opts: ProjectOptions & { framework?: string; json?: boolean }) => {
        if (opts.framework === undefined) return emit(ctx, topic, await master(ctx, `${topic}-master`), opts.json);
        const found = await frameworkGuide(ctx, opts.framework, topic === 'flags' ? 'feature-flags' : 'billing', opts);
        if (found.text === null) throw new CliError('not-found', `There is no ${topic} guide for ${found.pick.package} (line ${String(found.pick.line)}) yet.`, { hint: '`bridge guide list` shows which guides exist per framework.' });
        emit(ctx, topic, found.text, opts.json, lineFacts(found.pick));
      }),
    );
  }
  for (const topic of ['mechanisms', 'orientation', 'fit-together', 'integration-success', 'mcp-and-cli'] as const) {
    guide
      .command(topic)
      .description({ mechanisms: 'How Bridge works: limits, counters and gauges, UI levels, customisation', orientation: 'What Bridge does: a short map to relay to a developer', 'fit-together': 'How roles, plans, limits and flags fit together', 'integration-success': 'The message to give at the end of a finished integration', 'mcp-and-cli': "Protect your app's MCP endpoint and sign users in to your own CLI" }[topic])
      .option('--json', 'Give a JSON envelope instead of the markdown')
      .action(action(deps, async (ctx, opts: { json?: boolean }) => emit(ctx, topic, await master(ctx, topic), opts.json)));
  }
  guide
    .command('decision <domain>')
    .description(`A decision guide: the questions to ask the developer and the defaults to apply. One of: ${DECISIONS.join(', ')}`)
    .option('--json', 'Give a JSON envelope instead of the markdown')
    .action(
      action(deps, async (ctx, domain: string, opts: { json?: boolean }) => {
        if (!(DECISIONS as readonly string[]).includes(domain)) throw new CliError('invalid', `${domain} is not a decision domain: ${DECISIONS.join(', ')}.`);
        emit(ctx, `decision:${domain}`, await decisionGuide(ctx, domain), opts.json);
      }),
    );
  for (const framework of ALL_FRAMEWORKS) {
    projectOptions(
      guide
        .command(framework)
        .argument('[feature]', `One of: ${Object.keys(FEATURES).join(', ')} (default integration)`)
        .description(framework === 'javascript' ? "The guide for any other JavaScript app (auth-core), for the project's version: integration, or server" : `The integration guide for ${framework}, for the project's version`)
        .option('--json', 'Give a JSON envelope instead of the markdown'),
    ).action(
      action(deps, async (ctx, feature: string | undefined, opts: ProjectOptions & { json?: boolean }) => {
        const wanted = feature ?? 'integration';
        if (!(wanted in FEATURES)) throw new CliError('invalid', `${wanted} is not a feature: ${Object.keys(FEATURES).join(', ')}.`);
        const found = await frameworkGuide(ctx, framework, wanted, opts);
        if (found.text === null) throw new CliError('not-found', `There is no ${wanted} guide for ${found.pick.package} (line ${String(found.pick.line)}) yet.`, { hint: '`bridge guide list` shows which guides exist per framework.' });
        emit(ctx, `${framework}:${wanted}`, found.text, opts.json, lineFacts(found.pick));
      }),
    );
  }
  for (const journey of JOURNEYS) {
    projectOptions(
      guide
        .command(journey.name)
        .description(`The ${journey.name} journey: its steps, its decision guide and, with --framework, that framework's guide`)
        .option('--framework <name>', `One of: ${ALL_FRAMEWORKS.join(', ')}`)
        .option('--json', 'Give a JSON envelope instead of the markdown'),
    ).action(
      action(deps, async (ctx, opts: ProjectOptions & { framework?: string; json?: boolean }) => {
        const parts = [`# ${journey.name} — a Bridge journey`, '', ...journey.steps, '', QUESTIONS];
        if (journey.decision !== null) parts.push('', `## Decision guide: ${journey.decision}`, '', await decisionGuide(ctx, journey.decision));
        if (opts.framework !== undefined && journey.feature !== null) {
          const found = await frameworkGuide(ctx, opts.framework, journey.feature, opts);
          parts.push('', found.text === null ? `## No ${journey.feature} guide for ${opts.framework}\n\n\`bridge guide list\` shows which guides exist.` : `## ${opts.framework} ${journey.feature} guide\n\n${found.text}`);
        }
        emit(ctx, journey.name, parts.join('\n'), opts.json);
      }),
    );
  }
}
