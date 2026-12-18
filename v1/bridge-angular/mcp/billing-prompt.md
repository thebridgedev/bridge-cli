# Bridge Angular — Billing (bridge-angular 1.0)

You are adding **plans and payments** to an Angular app with `@nebulr-group/bridge-angular` 1.0. Bridge keeps the subscription and talks to Stripe; the app never handles a card. The package shows the plans, sends people to Stripe's checkout, brings them back, opens the billing portal, and tells people about trials, failed payments and plan limits. If Bridge is not set up in the project yet, do `bridge guide angular` (MCP: `get_integration_guide topic=integration framework=angular`) first.

`bridge guide billing` (MCP: `get_integration_guide topic=billing-master`) is the end-to-end billing journey across frameworks; `bridge guide fit-together` (MCP: `topic=fit-together`) explains how plans, limits, roles and flags fit together. Read `fit-together` before setting up plans.

## The one rule for app code

**Every gate in app code is a flag.** Whether someone gets a feature is a flag whose rule names the plan feature: `bridge:billing.entitlement.<feature> eq true`. App code never reads the plan, a plan feature, a role or a privilege list to decide what someone may see or do; the billing facts (plan name, trial end, usage) are for showing only.

Two things are not gates: **numbers** are plan limits (below), and **permission on one specific record** stays in app code.

The server enforces: the API endpoint that creates the thing holds a unit of the limit and refuses over it, and checks the flag (a backend package). The browser shows or hides: the plan page, the notices, `<bridge-quota-gate>` and the upgrade dialog tell people where they stand and offer the upgrade.

## Decide first: plans are the developer's

Plan names, prices, currencies, trials, features and limits are product decisions. Ask the developer and wait; never invent a price or a trial. Then create each plan in one step:

| | MCP | CLI 1.0 |
|---|---|---|
| A plan with prices, trial, features and limits | `apply_plan` | `bridge plan create <key> --name <name> --price "19 EUR/month" --price "190 EUR/year" --trial --trial-days 14 --feature analytics --limit tickets=100` (or `--no-trial`) |
| Read them | `list_plans`, `get_plan` | `bridge plan list`, `bridge plan get <key>` |
| Change one part | `set_plan_price`, `add_plan_feature`, `set_plan_quota` | `bridge plan price set <plan> "<amount> <CURRENCY>/<interval>"`, `bridge plan feature add <plan> <feature>`, `bridge plan limit set <plan> tickets=100` |
| What the app counts | `list_plan_quotas` | `bridge metric list`, `bridge metric set <key> --kind counter` (or `gauge`) `--name "<name>"` |
| A per-unit price instead of a hard limit | `set_plan_quota` with `policy: "metered"` | `--usage-price "api.calls 0.002 EUR/month included 10000"` on `bridge plan create`; on an existing plan `bridge plan usage-price set <plan> "api.calls 0.002 EUR/month included 10000"` |

A free plan is a plan with a `0` price. A limit is hard (refused over it); a usage price is metered (the overage is billed, never refused). `seats` is built in: Bridge counts the workspace's members and refuses an invite over the plan's `seats` limit itself.

## Stripe

`bridge stripe status` (MCP: `get_stripe_status`) says whether payments are connected. The developer connects Stripe themselves, never through you: `bridge stripe connect` in their own terminal, which asks for the `sk_test_…` key without echo, or the Bridge dashboard. Never put a key in a command line, a file or the chat. Live keys come at going live (`bridge guide decision going-live`).

Checkout returns to the app's subscription page on one of the app's registered browser addresses, which every app already has. `bridge billing settings --return-url <url>` (MCP: `update_app` `checkoutReturnUrl`) sets another.

## Step 1: the billing pages, one route

```ts
// src/app/app.routes.ts
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes, BridgeBillingRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'auth', children: BridgeAuthRoutes },
  { path: 'subscription', children: BridgeBillingRoutes },
  // the app's own pages
];
```

| Page | What it does |
|---|---|
| `/subscription` | The current plan, usage, the next invoice, the billing portal button, changing plan |
| `/subscription/plan` | Picking a plan to start: the paywall page. Once a plan is active, the person goes back where they were |
| `/subscription/error` | Where a failed checkout lands |
| `/subscription/success` | Older checkout returns; goes on to `/subscription` |
| `/subscription/invoices/<id>` | One invoice, printable, opened from the invoices list on the subscription page |

- The pages load on first visit, in a chunk of their own. Their options go in the route's `data`: `back` (`'/dashboard'`, or `false` for no Back link), `appName`, `checkoutNotice`, `invoices`, `billingDetails`, `addCard`, `addons`, `usage`, `usageLabels` (`{ qr_codes: 'QR codes' }`), `nextInvoice`, each `true` by default.
- Move the pages with `{ path: 'billing', children: BridgeBillingRoutes }` and `provideBridge({ billing: { base: '/billing' } })` to match.
- **The paywall**: while the standard flag `bridge-app-active` is off for a workspace (it is on while the workspace has a plan, or the app sells none), signed-in people on protected pages go to the plan page. Move it with `billing: { paywall: '/welcome' }`, or turn it off with `billing: { paywall: false }`.
- `<bridge-checkout-notice>` (on the subscription page already) confirms a checkout once on return and shows "You're on Pro now". Put it on any other page the checkout returns to; it is imported from `@nebulr-group/bridge-angular/billing`.

A link to the subscription page in the app's navigation, behind the standard flag that says who may manage billing:

```html
<bridge-feature-flag key="bridge-billing-manage"><a routerLink="/subscription">Billing</a></bridge-feature-flag>
```

`<bridge-profile-menu>` already has this row, behind the same flag.

### The welcome page: offer it, never create it unasked

A `/welcome` page for new customers (a plan choice in the app's own words) is an offer: suggest it in one line, and build it only if the developer says yes, as a page with `<bridge-plan-picker />` (from `@nebulr-group/bridge-angular/billing`) and `billing: { paywall: '/welcome' }`.

## Step 2: notices

```ts
// the root component: BillingNotice from '@nebulr-group/bridge-angular', in `imports`
template: `
  <bridge-bootstrap>
    <bridge-billing-notice />
    <router-outlet />
  </bridge-bootstrap>
`,
```

It shows the one notice worth showing now: blocked, payment due, needs a plan, trial ending, ending, or a change waiting. `mode="hard"` covers the page while the workspace is locked for payment; the owner leaves through the billing page. `billingGate()` (`{ locked, severity, noticeState, recoveryUrl }`) and `billingLocked()` are the lock as signals.

## Step 3: plan features are flags

List the feature on the plan, rule a flag on it, and gate on the flag:

```bash
bridge plan feature add pro analytics
bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"
```

(MCP: `add_plan_feature`, then `create_feature_flag` with that rule.)

```html
<bridge-feature-flag key="analytics" [upgrade]="true">
  <app-analytics />
</bridge-feature-flag>
```

A page is a route rule `{ match: '/analytics', featureFlag: 'analytics', redirectTo: '/subscription' }`. With `[upgrade]="true"`, a workspace whose plan lacks the feature sees an upgrade prompt that opens the upgrade dialog. `bridge guide angular feature-flags` has the rest.

## Step 4: plan limits

### The server refuses over the limit

The API endpoint that creates the thing holds one unit first, with the app's key, and answers `402` over the limit. That is the backend package's job:

- An Express API, or API routes in the SSR `server.ts`: `requireQuota('tickets')` from `@nebulr-group/bridge-express` (`bridge guide express billing`).
- A NestJS API: `@RequireQuota('tickets')` from `@nebulr-group/bridge-nestjs` (`bridge guide nestjs billing`).

Hold every metric a plan limits or prices, on every path that creates the thing (an MCP tool, a job, a form handler), and gate those endpoints on `bridge-app-active` too, so a workspace with no plan is refused instead of getting no limit. Count once, on the server: never count the same action in the browser.

### The browser shows where people stand

- **Level 0, no code**: call the endpoint with `bridgeFetch`. A `402` that says a limit was reached (`QUOTA_EXCEEDED`) or a plan feature is missing (`FEATURE_NOT_IN_PLAN`) opens the upgrade dialog by itself. `HttpClient` in the browser does not go through `bridgeFetch`: use `bridgeFetch` for these calls.

  ```ts
  import { bridgeFetch } from '@nebulr-group/bridge-angular';
  const response = await bridgeFetch('/api/tickets', { method: 'POST', body: JSON.stringify(input) });
  ```

- **Level 1**: `<bridge-quota-gate>` disables the actions inside once the metric is at its hard limit, with an upgrade line; `<bridge-quota-banner metric="tickets" />` says the limit is near (from 80%) or reached. Both are in the main entry.

  ```html
  <bridge-quota-gate metric="tickets" [atLimit]="limit">
    <button type="button" (click)="createTicket()">New ticket</button>
  </bridge-quota-gate>
  <ng-template #limit let-quota>{{ quota.used }} of {{ quota.limit }} used. <a routerLink="/subscription">Upgrade</a></ng-template>
  ```

  The gate disables what is inside with a `<fieldset disabled>`, so put a link's action behind a button. It never disables on "not known yet", for a metric without a limit, or for a metered limit.

- **Level 2**: your own display with `useQuota('tickets')` in a component field: `loading`, `unlimited`, `used`, `limit`, `remaining`, `warningLevel`, `kind`, `snapshot`. The numbers move by themselves when usage or the plan changes; while loading they are `null`, never a made-up 0.

Do not proxy usage through your own API for the display: the package reads it from Bridge. `onBridgeQuotaExceeded((refusal) => …)` runs your code for each refused limit; `openUpgrade({ kind: 'feature', entitlement })` opens the dialog yourself; `billing: { upgradeDialog: MyDialog }` replaces it (a standalone component with the inputs of `UpgradeDialogProps`), `false` turns it off.

## Step 5: the billing portal and the plan

`<bridge-billing-portal-button />` opens Stripe's billing portal and `<bridge-plan-picker />` the plan choice; both show their controls only to people the `bridge-billing-manage` flag lets in. `<bridge-current-plan />`, `<bridge-current-usage />`, `<bridge-next-invoice />` and `<bridge-subscription-status />` show the plan; all come from `@nebulr-group/bridge-angular/billing`. `billing()`, `plans()` and `usage()` are the signals behind them, for showing only.
