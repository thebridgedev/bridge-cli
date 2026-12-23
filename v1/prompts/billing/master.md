# Bridge Billing — Master Integration Prompt (1.0)

You are integrating **Bridge billing** into a user's application, on the new Bridge and its 1.0 plugins: plans with prices and trials, Stripe Checkout, the subscription pages and the paywall, notices for trials and failed payments, and plan limits enforced on the server.

> **The one rule for app code: every gate is a flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why (a privilege, a plan feature, a rollout). App code never reads a role, a privilege list, the plan or a plan feature to decide what someone may see or do. Numbers are plan limits, and permission on one specific record stays in app code. `bridge guide fit-together` has the whole rule.

This prompt is framework-agnostic. It orchestrates discovery and the pricing model; the install commands and code live in the per-framework guides fetched in Step 4.

> **This is the 1.0 line.** The subscription pages come from `@nebulr-group/bridge-svelte@alpha`; limits are enforced on the server with `@nebulr-group/bridge-nestjs@alpha` or `@nebulr-group/bridge-auth-core@alpha` (`/server`). Each needs one setting, the app's issuer, and a server that counts usage also needs an app key (`BRIDGE_APP_KEY`). Next.js, React, Angular and Express have 1.0 plugins too (`@nebulr-group/bridge-nextjs` (Next.js), `@nebulr-group/bridge-react` (React), `@nebulr-group/bridge-angular` (Angular) and `@nebulr-group/bridge-express` (Express)), each with its own billing guide.

> **Related master prompts:** billing belongs to a workspace, so it needs sign-in. If the app has no Bridge sign-in yet, run `bridge guide` first, then come back here.

## Step 0 — Sign in to Bridge

Install CLI 1.0 (`npm install -g @nebulr-group/bridge-cli@alpha`, or `npx @nebulr-group/bridge-cli@alpha …`) and run `bridge auth login`; the developer signs in and approves the CLI in the browser. `bridge auth whoami` says which app commands act on.

**Connected through the Bridge MCP server instead?** Skip the login. Every CLI step below has a tool; use the tool and do not translate by hand.

| Operation | MCP | CLI |
|---|---|---|
| Plans with prices, trials, features and limits | `list_plans` | `bridge plan list` |
| Create a plan, or reshape one in one call | `create_plan`, or `apply_plan` | `bridge plan create <key> …`, or `bridge plan apply <file>` |
| Add or change one price | `set_plan_price` | `bridge plan price set <plan> "<amount> <CURRENCY>/<interval>"` |
| Add or change a limit | `set_plan_quota` | `bridge plan limit set <plan> <metric>=<n>` |
| A per-unit price above an included amount | `set_plan_quota` (`policy: metered`) | `bridge plan usage-price set <plan> "<metric> <amount> <CURRENCY>/<interval> included <n>"` |
| What the app counts, with its kind | `list_plan_quotas`, `set_plan_quota` (`kind`) | `bridge metric list`, `bridge metric set <key> --kind counter\|gauge` |
| The server's app key | `create_integration_key_code`, then run the command it returns | `bridge key code`, then run the command it prints |
| A feature a plan sells | `add_plan_feature` | `bridge plan feature add <plan> <key>=<name>` |
| Is Stripe connected? | `get_stripe_status` | `bridge stripe status` |
| Connect Stripe (test mode) | — (the developer, in the Bridge dashboard; the keys never go through you) | — (the developer runs `bridge stripe connect` in their own terminal) |
| Where payers return after checkout | `update_app` (`checkoutReturnUrl`) | `bridge billing settings --return-url <url>` |
| This prompt | `get_integration_guide` (topic `billing-master`) | `bridge guide billing` |
| The per-framework billing guide (Step 4) | `get_integration_guide` (topic `billing`) with the framework | `bridge guide billing --framework <name>` |
| How limits are enforced end to end | `get_integration_guide` (topic `mechanisms`) | `bridge guide mechanisms` |

## Step 1 — Discover projects

Scan the current directory and its immediate subdirectories for `package.json` files. For each one:

1. **Package manager** from the lock file (`bun.lock` → `bun`, `pnpm-lock.yaml` → `pnpm`, `yarn.lock` → `yarn`, else `npm`).
2. **Framework**: `@sveltejs/kit` → SvelteKit; `@nestjs/core` → NestJS; `next` → Next.js (check it before `react`); `react` → React; `@angular/core` → Angular; `express` → Express (backend); any other JavaScript server → auth-core (`bridge guide javascript server`).
3. **Bridge sign-in installed?** `@nebulr-group/bridge-svelte` at `1.0.0-alpha.*` or later, with `bridgeBootstrap()` in `src/routes/+layout.ts`. If not, stop and run `bridge guide` first. A version below `1.0.0` is the 0.x line, which does not work with the new Bridge.
4. **Billing already wired?** The subscription pages are served (`src/routes/subscription/[...bridge]/+page.svelte` rendering `<BridgeBillingRoutes />`) and `bridge plan list` returns at least one plan. If billing looks complete, go to **Step 1b**.
5. **Existing billing system?** `stripe`, `@stripe/*`, `paddle-*`, `lemon-squeezy`, `chargebee`: name any found.
6. **Note the git state, before you edit anything.** Run `git status` in each project and record one of: clean; uncommitted changes already there (note which files); not a git repo, or no commits yet. Never run `git init`, `git add`, `git stash` or `git commit`, and do not ask the developer about git. From your first edit on, keep a record of each change (its file, what it is, whether the file is new): the success message counts its footprint from that record.

## Step 1b — Audit existing billing wiring

- `bridge plan list`: are plans defined, with prices?
- The subscription pages are served (the file above)
- `<BillingNotice />` in the root layout, so trial ends and failed payments are shown
- Every code path that creates a limited or counted thing holds the limit: each HTTP handler (NestJS: `@RequireQuota`; SvelteKit or another server: `usage.hold` on the auth-core server client), and also each MCP tool, job, queue worker or webhook that creates one (`usage.hold` on the auth-core server client). Search the code for every place that saves the thing, not only the routes
- The server's `BRIDGE_APP_KEY` holds the privilege `billing.usage:write` (`bridge key list`, MCP `list_api_tokens`: each key's privileges, never its secret)

**Decision:** fully wired → nothing to add: skip to **Step 5**; partly wired → tell the user exactly what's missing and add only that; plans missing → continue from Step 3.

## Step 2 — Present findings and confirm

```
I found:

1. ./my-app — SvelteKit (frontend, bun), Bridge sign-in set up, no billing yet
2. ./my-api — NestJS (backend, bun)

Which should I wire billing into? (all / by number)
```

Wait for confirmation before proceeding.

## Step 3 — Understand the pricing model

**Which plans? Ask when the developer has not said.** A request like "We want to set up Billing in this app with The Bridge" names no plans. When the developer described none and the app has no plans yet (`bridge plan list`, MCP `list_plans`, returns none), offer two ways in, in these words, and wait for the answer:

```
Just getting started and testing? I can create an example Free and Pro plan for you.
Or describe your plans and I'll set them up.
```

- **The example** is two plans and nothing else: `free`, named "Free", 0 EUR a month; `pro`, named "Pro", 19 EUR a month, no trial. No limits, no features. Choosing it is the confirmation: say in one line which two plans you will create, then go to Step 3b and create them as "The example plans" shows.
- **Their own plans:** ask them to describe them, as below.

When the developer already described their plans, skip the question. When the app already has plans, show them (`bridge plan list`) and ask what to change; do not offer the example.

For their own plans, ask the developer to describe their pricing in plain language:

> "Describe your plans: names, prices, and what each plan includes or limits. For example: 'Free with 3 projects. Pro at 29 USD a month or 290 a year, with 50 projects and analytics, and a 14-day trial.'"

From their answer, fill these tables and show them back before creating anything.

**Plans:**

| key | name | trial |
|-----|------|-------|
| `free` | Free | — |
| `pro` | Pro | 14 days |

**Prices** (one per currency and interval; a plan can have several):

| plan | price |
|------|-------|
| `free` | `0 USD/month` |
| `pro` | `29 USD/month` |
| `pro` | `290 USD/year` |

> **A plan can carry a monthly and a yearly price.** "29 a month or 290 a year" is **one plan with two prices**, never `pro-monthly` and `pro-yearly`. A free plan gets a price of 0.

**Limits** (numbers that differ between plans):

| plan | metric | limit | kind | past the limit |
|------|--------|-------|------|----------------|
| `free` | `projects` | 3 | gauge | refused |
| `pro` | `projects` | 50 | gauge | refused |
| `pro` | `exports` | 100 included | counter | 0.05 USD each above it |

**Counter or gauge?** If deleting it frees room, it's a gauge (projects, tickets, files): the server sets how many exist. If it happened, it's a counter (exports, API calls, AI completions): the server counts each one, and it starts again each period. `seats` and `api.calls` are built in: Bridge counts a workspace's members itself, and refuses an invite past the seat limit on its own. The developer decides the metric list; you decide the kind from that sentence and say why in one line.

**Past the limit:** refused (a limit, `--limit <metric>=<n>`) or charged per extra unit (a usage price with an included amount, `--usage-price`, which never refuses). One metric is one or the other.

**Plan features** (on for some plans, off for others):

| plan | feature |
|------|---------|
| `pro` | `analytics` (Analytics) |

A feature on `pro` goes in `pro`'s features list and not in `free`'s. It reaches flag rules as `bridge:billing.entitlement.analytics`: the flag that controls the feature uses the rule `bridge:billing.entitlement.analytics eq true`, so no rule names a plan.

If there are no limits or features, those tables are empty: skip their commands below.

**Do not create anything until the developer confirms all tables.**

## Step 3b — Connect Stripe, then create the plans

Paid prices are created in Stripe as they are saved, so connect Stripe first. `bridge stripe status` (MCP: `get_stripe_status`) says whether it is connected. If not, the developer connects it: Stripe's keys are theirs (from `dashboard.stripe.com/apikeys`) and never go through you. Tell them to enter them in the Bridge dashboard, or to run this in their own terminal, which asks for the test secret key (`sk_test_…`) without echo:

```bash
bridge stripe connect --publishable-key pk_test_…
```

Never ask for a key; if they paste one into the chat, don't use it. Go on once Stripe shows as connected.

### The example plans

When the developer chose the example, Stripe is connected with its test keys (`sk_test_…`, `pk_test_…`; `bridge stripe connect` refuses a live key unless `--live` is given): Stripe's test card pays only in test mode. Create exactly these two plans, nothing else (no metrics, limits or features, so no app key either), then go to Step 4:

```bash
bridge plan create free --name Free --price "0 EUR/month"
bridge plan create pro --name Pro --price "19 EUR/month" --no-trial
```

(MCP: `create_plan` with `key: "free"`, `name: "Free"`, `amount: 0`, `interval: "month"`, `currency: "EUR"`; then `create_plan` with `key: "pro"`, `name: "Pro"`, `amount: 19`, `interval: "month"`, `currency: "EUR"`, `trial: false`.) A plan priced 0 needs no trial decision; a paid one does, and `--no-trial` (MCP `trial: false`) is the example's. Give the free plan its currency on MCP too: `create_plan` saves a price with no currency in USD.

### Their own plans

The metrics, and each plan in one command, from the confirmed tables:

```bash
bridge metric set projects --kind gauge --name "Projects"
bridge metric set exports --kind counter --name "Exports"

bridge plan create free --name "Free" --price "0 USD/month" --limit projects=3
bridge plan create pro --name "Pro" \
  --price "29 USD/month" --price "290 USD/year" \
  --trial-days 14 \
  --feature analytics=Analytics \
  --limit projects=50 \
  --usage-price "exports 0.05 USD/month included 100"
```

A paid plan needs `--trial-days <n>` (add `--card-required` to ask for a card up front) or `--no-trial`: without one the command stops and asks (`DECISION_NEEDED`), and nothing is created. To change one entry later: `bridge plan price set`, `bridge plan limit set`, `bridge plan feature add`, `bridge plan usage-price set`; `bridge plan update <key>` with a list replaces that whole list.

**The server's app key.** The server holds and counts usage with `BRIDGE_APP_KEY`. Get it with a one-time code: `create_integration_key_code` (MCP) or `bridge key code` (CLI) returns the code and the exact command to run in the server project's root folder:

```bash
npx @nebulr-group/bridge-cli@<version> key save --code <code> --server <bridge>
```

Run the command as it was returned. It writes `BRIDGE_APP_KEY` into the project's env file (readable only by its owner, kept out of git) and prints only "saved". The key holds what a working integration needs, `billing.usage:write` and reading flags included. Never read the env file or print the key.

**Where the limit is enforced: on the server, where the action happens.** Bridge counts the usage your server reports and knows each plan's limit; the server holds a unit before it does the thing, and refuses at the limit with `402`. NestJS: `@RequireQuota('exports')` on the handler (a counter), `@RequireQuota('projects', { current })` with `@SyncQuota('projects', { current })` on delete (a gauge). SvelteKit `+server.ts` or another JavaScript server: the auth-core server client's `usage.hold(actor, metric, …)`.

**Every path that creates the thing holds the limit, not only HTTP routes.** An MCP tool, a job, a queue worker or a webhook that saves one holds it too, with the auth-core server client (in NestJS the same client is injected as `BRIDGE_SERVER`): `const hold = await bridge.usage.hold(actor, metric, { quantity })` before saving, `await hold.confirm()` after, `await hold.giveBack()` if the save failed. For a tool that saves several at once, hold them all in one call with `quantity`. Never save first and call `usage.count` after for a metric a plan limits or prices: `count` never refuses, so a hard limit is not enforced on that path. Hold a usage-priced metric the same way: the hold never refuses a usage price, and a hard limit added to the plan later then works with no code change.

The browser shows the numbers and the upgrade dialog from the same limit, and never counts. `bridge guide mechanisms` has the whole model.

## Step 4 — Fetch and apply the per-framework guide

| Framework | Command |
|-----------|---------|
| SvelteKit (the pages, the paywall, the notices) | `bridge guide billing --framework svelte` |
| NestJS (limits and plan features on the server) | `bridge guide billing --framework nestjs` |
| Next.js, React, Angular, Express | `bridge guide billing --framework nextjs` (or `react`, `angular`, `express`) |
| Any other JavaScript app | `bridge guide javascript`, `bridge guide javascript server` |

Wire the frontend first, then the backend. **When the per-framework guide is done, return here and continue with Step 4b.**

## Step 4b — The paywall (on by default)

A signed-in workspace whose plan does not allow using the app is sent to the plan page (on SvelteKit, `/subscription/plan`, served by the subscription catch-all) and can't use the app until it picks a plan. It is the flag `bridge-app-active`, whose rule Bridge keeps for every app: while it is off for the workspace, the paywall shows. **Leave it on unless the developer opts out**; it is the expected first-run experience.

**The server enforces it too.** The paywall in the browser stops nobody who calls the API directly, so every backend checks the same flag on each handler a workspace needs a plan for (at least each one that holds a limit). NestJS: `@RequireFlag('bridge-app-active')` on the handler, or `@RequireFlag({ all: ['bridge-app-active', '<its flag>'] })` when it has a flag of its own (the NestJS billing guide shows it); a workspace with no plan is refused `402 FEATURE_NOT_IN_PLAN`. SvelteKit `+server.ts` or another JavaScript server: `(await bridge.flags.forRequest(request)).enabled('bridge-app-active')` on the auth-core server client before the handler does anything, and answer `402` when it is off.

- The per-framework guide mounts the subscription pages. Do **not** create a separate welcome page on your own.
- A dedicated onboarding page such as `/welcome` is a product choice: **ask the developer**. Only if they say yes, add it as the per-framework guide shows and point `billing: { paywall: '/welcome' }` at it.
- If the developer does **not** want a forced paywall: `billing: { paywall: false }` in `bridgeBootstrap()`. The subscription pages still work for self-serve upgrades.

## Step 5 — Tell the developer what they just got

**Do not skip this step.** Fetch the integration success guide (MCP: `get_integration_guide` topic `integration-success`; CLI: `bridge guide integration-success`) and output its MESSAGE 2 (plans, billing or plan limits), personalised. The very first character of your response must be `█`, unless the next rule applies.

- **When a step did not go through** (the build or an install failed, say), the first line is a "Heads up:" line naming it, then the banner.
- Fill every `[placeholder]` by the guide's substitution rules: the plan keys, the subscription route, the paywall, the plan limits and where each is enforced. Count `[footprint]` from your record of each edit, never estimate; pick `[see-every-change]` from the git state you noted in Step 1; give each line of `[what-i-changed]` its size in changes. Plans, prices and Stripe settings made through the CLI or MCP are app settings, not code
- Output MESSAGE 2 only: never the `WHICH MESSAGE TO SHOW` part, the MESSAGE headings or the substitution guide

### What you should see

When the example plans were made, put these steps right below Step 5's success message. They hold for SvelteKit, React, Next.js and Angular alike: each serves the same subscription pages (`BridgeBillingRoutes`, under `/subscription` unless `billing.base` moved them).

1. Start the app, open it in the browser, and sign in (or sign up).
2. A new workspace has no plan yet, so the paywall shows "Choose a plan" (`/subscription/plan`). With the paywall turned off, open `/subscription` instead.
3. Click "Choose Pro" ("Upgrade to Pro" on a workspace already on Free). Stripe's checkout opens.
4. Pay with the test card `4242 4242 4242 4242`, any future expiry date, any CVC, any name and postcode.
5. Stripe sends you back to the app's subscription page (`/subscription`; the return address in `bridge billing settings` wins when one is set). It says "You're on Pro now", and Current plan shows Pro.

If "Choose Pro" says "Changing the plan is not available right now", the checkout was refused: the browser console says why (`[bridge] The checkout could not start. …`), and so does the app's event log (`bridge event list`, `billing.checkout_refused`). On a development app any `localhost` port is accepted; an app on its own domain needs that address among its browser origins (`bridge app address`).

A backend on its own (NestJS, Express, another JavaScript server) has no pages, so there is nothing to click: say so, and give what can be checked instead (`bridge plan list` shows `free` and `pro`, `bridge stripe status` shows Stripe connected). Checkout needs a frontend: offer the per-framework billing guide for it. Once a workspace is on Pro, the backend's handlers that check `bridge-app-active` answer instead of refusing with `402`.

## Step 6 — Offer follow-on tracks

- **Limits on the server**: if the backend was not wired in this session, `bridge guide billing --framework nestjs` (one decorator per handler)
- **Limits in the UI**: the upgrade dialog already opens on the server's `402`; `<QuotaGate>` around a button and `useQuota` for "8 of 10" are in the SvelteKit billing guide
- **Portal**: "Manage billing" is already on the subscription page; the SvelteKit guide shows `<BillingPortalButton>` for elsewhere

Do not run these automatically: the developer decides when they want each.

---

## Reference — past the limit

| Setting | At the limit | When to use |
|--------|-----------------|-------------|
| a limit (`--limit <metric>=<n>`) | the server holds a unit before the action and refuses with `402 QUOTA_EXCEEDED` | projects, seats, anything included up to a number |
| a usage price (`--usage-price "<metric> <amount> <CURRENCY>/<interval> included <n>"`) | never refuses; each unit above the included amount is billed through Stripe. The server still holds each unit (as above) so it is counted | API calls, exports, storage, "N included, then $1 each" |

The refusal comes from **your** server: the backend plugin reads the limit and answers `402` before the handler runs, and if Bridge cannot answer it refuses with `503`, never lets the call through. The browser shows the limit and the upgrade dialog. Seats are the one limit Bridge refuses on its own, at the invite.
