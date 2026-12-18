# Bridge React — Billing (bridge-react 1.0)

You are adding **plans and payments** to a React app with `@nebulr-group/bridge-react` 1.0. Bridge keeps the subscription and talks to Stripe; the app never handles a card. The package shows the plans, sends people to Stripe's checkout, brings them back, opens the billing portal, and tells people about trials, failed payments and plan limits. The app's API holds plan limits on the server. If Bridge is not set up in the project yet, do `bridge guide react` (MCP: `get_integration_guide topic=integration framework=react`) first.

`bridge guide billing` (MCP: `get_integration_guide topic=billing-master`) is the end-to-end billing journey across frameworks; `bridge guide fit-together` (MCP: `topic=fit-together`) explains how plans, limits, roles and flags fit together. Read `fit-together` before setting up plans.

## The one rule for app code

**Every gate in app code is a flag.** Whether someone gets a feature is a flag whose rule names the plan feature: `bridge:billing.entitlement.<feature> eq true`. App code never reads the plan, a plan feature, a role or a privilege list to decide what someone may see or do; the billing facts (plan name, trial end, usage) are for showing only.

Two things are not gates: **numbers** are plan limits (below), and **permission on one specific record** stays in app code.

The server enforces: the API endpoint that creates the thing holds a unit of the limit and refuses over it, and checks the flag. The browser shows or hides: the plan pages, the notices, `<QuotaGate>` and the upgrade dialog tell people where they stand and offer the upgrade.

## Decide first: plans are the developer's

Plan names, prices, currencies, trials, features and limits are product decisions. Ask the developer and wait; never invent a price or a trial. Then create each plan in one step:

| | MCP | CLI 1.0 |
|---|---|---|
| A plan with prices, trial, features and limits | `apply_plan` | `bridge plan create <key> --name <name> --price "19 EUR/month" --price "190 EUR/year" --trial --trial-days 14 --feature analytics --limit tickets=100` (or `--no-trial`) |
| Read them | `list_plans`, `get_plan` | `bridge plan list`, `bridge plan get <key>` |
| Change one part | `set_plan_price`, `add_plan_feature`, `set_plan_quota` | `bridge plan price set <plan> "<amount> <CURRENCY>/<interval>"`, `bridge plan feature add <plan> <feature>`, `bridge plan limit set <plan> tickets=100` |
| What the app counts | `list_plan_quotas` | `bridge metric list`, `bridge metric set <key> --kind counter` (or `gauge`) |
| A per-unit price instead of a hard limit | `set_plan_quota` with `policy: "metered"` | `bridge plan usage-price set <plan> "api.calls 0.002 EUR/month included 10000"` |
| A plan file | `apply_plan` | `bridge plan apply <file>` |

A free plan is a plan with a `0` price. A limit is hard (refused over it); a usage price is metered (the overage is billed, never refused). `seats` is built in: Bridge counts the workspace's members and refuses an invite over the plan's `seats` limit itself.

## Stripe

Whether payments are connected: MCP `get_stripe_status`, CLI `bridge stripe status`. Stripe's keys are the developer's and never go through you: they connect Stripe in test mode themselves, in the Bridge dashboard or with `bridge stripe connect` in their own terminal (the key is asked for without echo). If they paste a key into the chat, don't use it and send them to one of those two. Live keys come at going live (`bridge guide decision going-live`). Checkout returns to the app's subscription page on one of the app's registered browser addresses, which every app already has; another return is set with MCP `update_app` `checkoutReturnUrl` or CLI `bridge billing settings --return-url <url>`.

## Step 1: the billing pages, one route

```tsx
<Route path="/subscription/*" element={<BridgeBillingRoutes />} />
```

inside `<BridgeBootstrap>`, next to the `/auth/*` route.

| Page | What it does |
|---|---|
| `/subscription` | The current plan, usage, the next invoice, invoices, the billing portal button, changing plan |
| `/subscription/plan` | Picking a plan to start: the paywall page. Once a plan is active, the person goes back where they were |
| `/subscription/error` | Where a failed checkout lands |
| `/subscription/success` | Older checkout returns; goes on to `/subscription` |
| `/subscription/invoices/<id>` | One invoice, printable |

- Every page has a "Back" link to `/`: `billing={{ back: '/dashboard' }}` on `<BridgeBootstrap>`, or `back={false}` on `<BridgeBillingRoutes>` for none.
- Move the pages with `billing={{ base: '/billing' }}` (and the route with them).
- **The paywall**: while the standard flag `bridge-app-active` is off for a workspace (it is on while the workspace has a plan, or the app sells none), signed-in people on protected pages go to the plan page. Move it with `billing={{ paywall: '/welcome' }}`, or turn it off with `billing={{ paywall: false }}`.
- `<BridgeBillingRoutes>` confirms a checkout once on return and shows "You're on Pro now". On any other page the checkout returns to, put `<CheckoutNotice />`.

A link to the subscription page in the app's navigation, behind the standard flag that says who may manage billing (the account menu `<ProfileMenu>` already has one):

```tsx
<FeatureFlag flagKey="bridge-billing-manage"><a href="/subscription">Billing</a></FeatureFlag>
```

### The welcome page: offer it, never create it unasked

A `/welcome` page for new customers (a plan choice in the app's own words) is an offer: suggest it in one line, and build it only if the developer says yes, as a page with `<PlanPicker />` and `billing={{ paywall: '/welcome' }}`.

## Step 2: notices

```tsx
import { BillingNotice } from '@nebulr-group/bridge-react';

<BridgeBootstrap {...settings}>
  <BillingNotice />
  <Routes>…</Routes>
</BridgeBootstrap>
```

It shows the one notice worth showing now: blocked, payment due, needs a plan, trial ending, ending, or a change waiting. `mode="hard"` covers the page while the workspace is locked for payment; the owner leaves through the billing page. `billingGate` (`{ locked, severity, noticeState, recoveryUrl }`) and `billingLocked` are the lock as stores (`useStore`).

## Step 3: plan features are flags

List the feature on the plan, rule a flag on it, and gate on the flag:

| | MCP | CLI 1.0 |
|---|---|---|
| The feature on the plan | `add_plan_feature` | `bridge plan feature add pro analytics` |
| The flag | `create_feature_flag` with the rule `bridge:billing.entitlement.analytics eq true` | `bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"` |

```tsx
<FeatureFlag flagKey="analytics" upgrade>
  <Analytics />
</FeatureFlag>
```

A page is a route rule `{ match: '/analytics', featureFlag: 'analytics', redirectTo: '/subscription' }`. With `upgrade`, a workspace whose plan lacks the feature sees an upgrade prompt that opens the upgrade dialog. The API checks the same flag (`bridge guide react feature-flags`, "On your server").

## Step 4: plan limits

### The server refuses over the limit

The React app runs in the browser; the API endpoint that creates the thing holds one unit first, and answers `402` with Bridge's body over the limit. That server holds the app key, saved with a one-time code (MCP `create_integration_key_code`, CLI `bridge key code`, then the command they return), never through you.

- **NestJS**: `@RequireQuota('tickets')` on the handler (`bridge guide nestjs billing`).
- **Express**: `@nebulr-group/bridge-express@alpha` (`bridge guide express`).
- **Any other JavaScript server**: `server.usage.hold(actor, 'tickets')` before saving, `hold.confirm()` after, `hold.giveBack()` if the save failed, and `quotaExceededBody(error)` as the `402` body when `isLimitReached(error)` (`bridge guide javascript server`, "Plan limits and usage").

Hold every metric a plan limits or prices, on every path that creates the thing.

### The browser shows where people stand

- **Level 0, no code**: call the endpoint with `bridgeFetch`. A `402` that says a limit was reached opens the upgrade dialog by itself.

  ```ts
  import { bridgeFetch } from '@nebulr-group/bridge-react';
  const response = await bridgeFetch('/api/tickets', { method: 'POST', body: JSON.stringify(input) });
  ```

  An API on another origin is listed in `tokenOrigins` on `<BridgeBootstrap>`, so the token goes there.

- **Level 1**: `<QuotaGate>` disables the actions inside once the metric is at its hard limit, with an upgrade line; `<QuotaBanner metric="tickets" />` says the limit is near (from 80%) or reached.

  ```tsx
  import { QuotaGate } from '@nebulr-group/bridge-react';

  <QuotaGate metric="tickets" atLimit={(quota) => <>{quota.used} of {quota.limit} used. <a href="/subscription">Upgrade</a></>}>
    <button onClick={createTicket}>New ticket</button>
  </QuotaGate>
  ```

- **Level 2**: your own display with `useQuota('tickets')`: `loading`, `unlimited`, `used`, `limit`, `remaining`, `warningLevel`, `kind`, `snapshot`. The numbers move by themselves when usage or the plan changes; while loading they are `null`, never a made-up 0.

Do not proxy usage through your own API for the display: the package reads it from Bridge. `onBridgeQuotaExceeded((refusal) => …)` runs your code for each refused limit; `billing={{ upgradeDialog: MyDialog }}` replaces the dialog, `false` turns it off.

## Step 5: the billing portal and the plan

`<BillingPortalButton />` opens Stripe's billing portal and `<PlanPicker />` the plan choice; both show their controls only to people the `bridge-billing-manage` flag lets in. `<CurrentPlan />`, `<SubscriptionStatus />`, `<CurrentUsage />` and `<Invoices />` show the plan; `billing`, `plans` and `usage` are the stores behind them, for showing only.

## The finished billing

- Plans, prices, trials, features and limits are the developer's answers.
- Stripe is connected by the developer (test mode while developing).
- A `/subscription/*` route renders `<BridgeBillingRoutes />`.
- `<BillingNotice />` sits inside `<BridgeBootstrap>`.
- Every plan-sold feature is a flag ruled on `bridge:billing.entitlement.<feature>`, gated with `<FeatureFlag>` or a route rule, and on the API.
- Every endpoint that creates a limited thing holds a unit and answers `402` over the limit.
- The browser calls those endpoints with `bridgeFetch`.
