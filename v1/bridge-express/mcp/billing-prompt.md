# Bridge Express 1.0 — Plan limits, plan features and the workspace's plan

You are making an Express API respect what each workspace's plan allows, with `@nebulr-group/bridge-express` 1.0. The server enforces: anyone can call the API directly, so the limit and the gate live on the route. The browser shows or hides (the frontend plugin's plan page, `<QuotaGate>`, the upgrade dialog on a `402`), and it reads the same decision the server makes. If the middleware is not set up yet, do `bridge guide express` (MCP: `get_integration_guide topic=integration framework=express`) first.

`bridge guide fit-together` (MCP: `topic=fit-together`) explains how plans, limits, roles and flags fit together: read it before setting up plans. `bridge guide mechanisms` (MCP: `topic=mechanisms`) is the one-page model of limits, counters and gauges and the upgrade dialog.

## The one rule for app code

**Every gate in app code is a flag.** Whether someone gets a feature is a flag whose rule names the plan feature: `bridge:billing.entitlement.<feature> eq true`. App code never reads the plan, a plan feature, a role or a privilege list to decide what someone may see or do; the billing facts (plan name, trial end, usage) are for showing only.

Two things are not gates and are not flags: **numbers** are plan limits (below), and **permission on one specific record** stays in app code.

## What billing means on the backend

| You want | On the backend |
|---|---|
| At most N of something per workspace | `requireQuota('metric', { current })` on the route that creates it, `syncQuota` on the one that deletes it |
| A yes/no the plan sells (analytics, exports) | A flag ruled on the plan feature: `requireFlag('…')` or a rule's `featureFlag` |
| Count usage that is billed or limited per period | `requireQuota('metric')` (a counter), or `meter('metric')` when nothing refuses |
| Show the workspace's plan, or keep your own copy | `bridge.management.forCaller(req).workspace.billing.get()` and the `subscription.*` webhooks |
| Checkout, plan picker, Stripe redirect | **Not here.** The frontend plugin (`BridgeBillingRoutes`) and Bridge handle it. Add no payments code to the backend. |

## Prerequisites

1. The middleware runs with `BRIDGE_APP_KEY` set (integration guide). The key saved with `bridge key save` holds what holding and counting a limit need (`billing.usage:write`).
2. The routes run behind the middleware and need a credential: a limit belongs to the caller's workspace, from the verified token. A caller with no workspace is refused `401`.

## Configure plans and limits

Plan names, prices, currencies, trials, features and limits are the developer's product decisions. Ask and wait; never invent a price or a trial. Then:

| | MCP | CLI 1.0 |
|---|---|---|
| A plan with prices, trial, features and limits | `apply_plan` (one call per plan) | `bridge plan create <key> --name <name> --price "29 USD/month" --price "290 USD/year" --trial --trial-days 14 --feature analytics --limit tickets=100` (or `--no-trial`) |
| Read them | `list_plans`, `get_plan` | `bridge plan list`, `bridge plan get <key>` |
| Change one part | `set_plan_price`, `set_plan_features`, `add_plan_feature`, `set_plan_quota` | `bridge plan price set <plan> "<amount> <CURRENCY>/<interval>"`, `bridge plan feature add <plan> <feature>`, `bridge plan limit set <plan> tickets=100` |
| What the app counts | `list_plan_quotas` | `bridge metric list`, `bridge metric set <key> --kind counter` (or `gauge`) `--name "<name>"` |
| A per-unit price instead of a hard limit | `set_plan_quota` with `policy: "metered"` | `--usage-price "api.calls 0.002 USD/month included 10000"` on `bridge plan create`; on an existing plan `bridge plan usage-price set <plan> "api.calls 0.002 USD/month included 10000"` |

```bash
bridge metric set tickets --kind gauge --name Tickets     # a level: deleting one frees room
bridge metric set exports --kind counter --name Exports   # happens; adds up each period
bridge plan create free --name Free --price "0 USD/month" --limit tickets=3 --limit exports=10
bridge plan create pro --name Pro --price "29 USD/month" --trial --trial-days 14 --feature analytics --limit tickets=unlimited --limit exports=1000
```

A free plan is a plan with a `0` price. A limit is hard (refused over it); a usage price is metered (the overage is billed, never refused). `seats` is built in: Bridge counts the workspace's members and pending invites and refuses an invite over the plan's `seats` limit itself.

**Stripe** is connected by the developer, never through you: `bridge stripe connect` in their own terminal (it asks for the `sk_test_…` key without echo) or the Bridge dashboard. `bridge stripe status` (MCP `get_stripe_status`) says whether it is connected, so you know whether to ask them.

**A workspace with no plan has no limits.** Bridge puts no workspace on a plan by itself: a new workspace picks one on the frontend's plan page (the paywall sends a workspace with no plan there) or signs up through a plan's sign-up link. Until it holds a plan, every `requireQuota` lets it through. If the developer wants every new workspace to start on the free plan, that is the frontend's paywall (choosing the free plan takes effect at once, no checkout); an API with no frontend moves each workspace itself, with `set_tenant_plan` (MCP), `bridge tenant set-plan` (CLI) or the plan picker on the workspace in the dashboard. Never promise a limit to a workspace that holds no plan.

**The server enforces the paywall too.** The paywall in the browser stops nobody who calls the API directly. Gate every route a workspace needs a plan for (at least each one with `requireQuota`) on the flag `bridge-app-active`, before the limit: a workspace with no plan is then refused `402 FEATURE_NOT_IN_PLAN` instead of getting no limit. A route with its own flag names both: `requireFlag({ all: ['bridge-app-active', 'tickets'] })`.

## Plan limits — on the route that creates the thing

```ts
import express from 'express';
import { requireFlag, requireQuota, syncQuota } from '@nebulr-group/bridge-express';

// A gauge: tickets exist, so the app counts them. `bridge-app-active` refuses a workspace with no plan.
app.post(
  '/tickets',
  requireFlag({ all: ['bridge-app-active', 'tickets'] }),
  requireQuota('tickets', { current: (ws) => tickets.countFor(ws.id) }),
  async (req, res, next) => {
    try {
      res.status(201).json(await tickets.create(bridge.actorOf(req)!.workspaceId!, req.body));
    } catch (error) {
      next(error);
    }
  },
);

// Deleting one frees room: after a 2xx the gauge is set to the new count.
app.delete('/tickets/:id', syncQuota('tickets', { current: (ws) => tickets.countFor(ws.id) }), async (req, res, next) => {
  try {
    await tickets.remove(bridge.actorOf(req)!.workspaceId!, req.params.id);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

// A counter: an export happens, so Bridge counts it.
app.post('/tickets/:id/export', requireFlag('bridge-app-active'), requireQuota('exports'), exportHandler);
```

Put the flag before the limit, so no unit is held for a request the flag refuses. What happens on a request:

- **Before the handler** Bridge holds one unit of the limit for this request, so two requests never both get the last one.
- **After a 2xx** the unit counts (a gauge is set to your `current`). A handler that answers 4xx or 5xx, or a client that went away, gives the unit back (Bridge also gives it back itself after 120 seconds).
- **At the limit** the request is refused before the handler runs:

```json
{ "statusCode": 402, "code": "QUOTA_EXCEEDED", "message": "…", "metric": "tickets", "used": 3, "limit": 3, "fix": "/subscription" }
```

- A workspace locked for payment gets `402 BILLING_GATE_ENGAGED`; when Bridge cannot answer, `503 QUOTA_UNAVAILABLE` with a `reason` (`missing_privilege`, `key_refused`, `refused`, `unreachable`, `misconfigured`), never a yes.
- `fix` is the middleware's `manageRoute` (default `/subscription`): `bridgeMiddleware(server, { manageRoute: '/account/billing' })`.
- `current` gets the verified workspace (`ws.id`, `ws.userId`, `ws.actor`, `ws.request`), from the token only.

The frontend reads that `402`: the frontend plugin's `bridgeFetch` opens the upgrade dialog. Count once, where the action happens: never count the same action in the browser and on the server.

### "Count this", without a limit

`meter('rows.imported', 100)` in the route counts for the caller's workspace once the response is 2xx, sent in batches; `bridge.count(actor, 'rows.imported', 100)` does the same in code. Use it only for a metric no plan limits or prices: `count` never refuses.

### Outside a route: MCP tools, jobs, workers

**Every path that creates a limited or priced thing holds the limit, not only the HTTP routes.** An MCP tool, a scheduled job or a queue worker has no request for `requireQuota` to read, so hold the unit with the auth-core server the middleware runs on, `bridge.server`:

```ts
import { isLimitReached } from '@nebulr-group/bridge-auth-core/server';
import type { Actor } from '@nebulr-group/bridge-express';

async function exportMany(actor: Actor, ids: string[]) {
  const hold = await bridge.server.usage.hold(actor, 'exports', { quantity: ids.length }); // throws at a hard limit
  try {
    const done = await exports.run(ids);
    await hold.confirm();
    return done;
  } catch (error) {
    await hold.giveBack();
    throw error;
  }
}
```

At the limit `hold` throws; `isLimitReached(error)` tells it apart, and a tool answers with a refusal naming the limit. `@nebulr-group/bridge-auth-core` comes with the package; add it with `@alpha` if the package manager does not let the app import it directly. Never save first and count after for a limited or priced metric.

A job with no caller reads a workspace's numbers with `bridge.quota('tickets', { workspace: id })` (`{ used, limit, … }`, or null when the plan sets no limit).

## Plan features are flags

A yes/no a plan sells is a flag like every other gate:

```bash
bridge plan feature add pro analytics
bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"
```

```ts
// rules: [{ match: '/analytics/**', featureFlag: 'analytics' }]   or, in the route:
app.get('/analytics', requireFlag('analytics'), analyticsHandler);
```

Over MCP: `add_plan_feature`, then `create_feature_flag` with that rule. A workspace whose plan lacks it gets `402 FEATURE_NOT_IN_PLAN` with `fix` pointing at the upgrade route. Who may use a feature is the flag; how many is the limit. A route can carry both: `requireFlag('exports'), requireQuota('exports')`.

## Read the workspace's plan on the server

To show the plan, or keep your own copy of it (never to decide access: that is a flag), read it through the management client, as the caller:

```ts
app.get('/account/plan', async (req, res, next) => {
  try {
    // { plan, status, access, features, limits, usage, periodEnd, trialEnd, cancelAtPeriodEnd, locked, … }
    res.json(await bridge.management.forCaller(req).workspace.billing.get());
  } catch (error) {
    next(error);
  }
});
```

`forCaller(req)` calls Bridge as the signed-in person, with their own privileges (every member may read their workspace's billing). From a job with no person, `bridge.management.workspace(workspaceId).billing.get()` uses the app key. `billing.usage()` gives the usage numbers.

To keep a copy current, receive the `subscription.created`, `subscription.plan_changed`, `subscription.canceled`, `subscription.trial_started`, `subscription.trial_will_end`, `subscription.past_due`, `payment.failed`, `entitlements.changed` and `quota.exhausted` webhooks (team guide: the receiver).

## Exceptions: direct plan-feature checks

Only when the developer explicitly asks for no flag: `requireEntitlement('analytics')` in the route refuses with `403 ENTITLEMENT_REQUIRED`. It asks the flag `bridge:billing.entitlement.analytics`, so it still never reads the plan itself.
