# Bridge Angular — Feature Flags (bridge-angular 1.0)

You are adding **feature flags** to an Angular app that uses `@nebulr-group/bridge-angular` 1.0. The goal: a page, a link, a button or a value is controlled by a switch in Bridge, changed without a redeploy. If Bridge is not set up in the project yet, do `bridge guide angular` (MCP: `get_integration_guide topic=integration framework=angular`) first; flags need nothing beyond that setup.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<bridge-quota-gate>` and `useQuota` in the browser: `bridge guide angular billing`), and **permission on one specific record** stays in app code ("only the author edits their post").

The browser shows or hides with the surfaces below; the app's API enforces the same flag on every call with a backend package (`requireFlag` in `@nebulr-group/bridge-express`, `@RequireFlag` in `@nebulr-group/bridge-nestjs`). A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Choose the surface first

Every case is already solved by the package. Do not subscribe to the flag results by hand or probe whether they have loaded.

| What you are gating | Use | Where |
|---|---|---|
| **A whole route**: the page must not open while the flag is off | a route rule `{ match, featureFlag, redirectTo }` | `provideBridge({ rules })` in `src/app/app.config.ts` |
| **One route, in the router** | `canActivate: [requireFlag(key, { redirectTo })]` | that route in `src/app/app.routes.ts` |
| **Markup**: a button, a panel, a nav link | `<bridge-feature-flag key>` | the component's template |
| **A value or behaviour**: a string, number or JSON flag, or a boolean in code | `useFlag(key, fallback)` or `flag(key, fallback)` (a signal) | a component field |
| **An endpoint** | the backend package's flag gate | the API (`bridge guide express feature-flags`, `bridge guide nestjs feature-flags`) |

Gating a route inside the page component is the common mistake: the page still loads and then has to leave. The route rule runs before the route renders, in the browser and, in an SSR app, on the server.

## Gate a whole route

```ts
// src/app/app.config.ts
provideBridge({
  issuer: environment.bridgeIssuer,
  rules: [
    { match: '/', public: true },
    { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
    { match: /^\/admin(\/|$)/, featureFlag: { all: ['admin-area', 'reports'] } },
  ],
});
```

- The rules guard every route the app has, with no `canActivate` to add: `provideBridge` runs them on every navigation.
- The first rule whose `match` fits decides. `match` is an exact path, a path with `*`, or a `RegExp`.
- `featureFlag` takes `'key'`, `{ any: [...] }` or `{ all: [...] }`. While it is off, the person goes to `redirectTo` (default: the home page after sign-in).
- A rule may carry `public: true` and `featureFlag` together: no session needed, and the page still closes while the flag is off. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A flag on for everyone can be read by anyone, so keep secrets, customer names and plan names out of flag keys and values.
- The guard runs again when the session or the flags change, so a flag turned off in Bridge closes an open page within about a second.
- Adding a flag to a path that already has a rule is an edit of that rule, not a new one.

For one route, `requireFlag` is a `CanActivateFn`:

```ts
// src/app/app.routes.ts
import { requireFlag } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'reports', component: Reports, canActivate: [requireFlag('reports', { redirectTo: '/' })] },
];
```

Without `redirectTo`, the navigation is refused.

## Gate markup

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FeatureFlag } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-nav',
  imports: [RouterLink, FeatureFlag],
  template: `
    <bridge-feature-flag key="reports">
      <a routerLink="/reports">Reports</a>
    </bridge-feature-flag>
  `,
})
export class Nav {}
```

What is inside shows while the flag is on. To make it only while the flag is on, and to read the flag's value, put it in an `<ng-template>`:

```html
<bridge-feature-flag key="theme">
  <ng-template let-value>Theme {{ value }}</ng-template>
</bridge-feature-flag>
```

| Input | What it does |
|---|---|
| `key` | The flag key (required) |
| `defaultValue` | The value while there is no result |
| `upgrade` | `[upgrade]="true"`: when the plan is the reason the flag is off, a small upgrade prompt in its place, which opens the upgrade dialog |
| `fallback` | An `<ng-template>` shown while it is off; it gets the value and `off` (`reason`: `'plan'` when the workspace's plan lacks the feature the rule names, `'off'` otherwise; `entitlement`, `why`, `openUpgrade`) |
| `messages` | Wording of the upgrade prompt |

```html
<bridge-feature-flag key="reports" [fallback]="noReports">
  <app-reports />
</bridge-feature-flag>
<ng-template #noReports let-off="off">
  @if (off.reason === 'plan') {
    <button type="button" (click)="off.openUpgrade()">Upgrade for reports</button>
  }
</ng-template>
```

## Values and behaviour in code

```ts
import { Component } from '@angular/core';
import { flag, useFlag } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-dashboard',
  template: `
    @if (reports.value) { <app-reports /> }
    <p>Theme: {{ theme() }}</p>
  `,
})
export class Dashboard {
  protected readonly reports = useFlag('reports');   // reports.value, reports.reason
  protected readonly theme = flag('theme', 'light'); // a signal: theme()
}
```

Make them in a component field. `flags` is the signal of every result and `flagsStatus` says whether they have loaded (for a loading state only, never to work around a gate). Values a rule may read (hints, such as `betaEnrolled`) that decide a route come from the two hints functions: in the browser `provideBridge({ hints: async ({ workspace }) => ... })` (`workspace` is `{ id }`, or null for a visitor; called before the first flag load and at every workspace switch), and with server-side rendering `bridgeSession({ hints: async (req, actor) => ... })` in `server.ts` (`actor` null for a visitor; called at most once per request, keep it quick and cache per workspace). `getBridge().flags.setHints(...)` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided on the server with the server's hints. Who the person is always comes from their token, never from a hint; keys starting with `bridge:` are left out. A visitor's hints change no answer: signed-out visitors see only flags with no rule, and any rule waits for sign-in. Example: the flag `dashboard-preview` with the rule `betaEnrolled eq true`, and the server hints `{ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }`. If a hints function throws or takes longer than `hintsTimeoutMs` (2000), the route is decided without the app's hints (it stays closed).

## On your API

The browser's gate is for showing; the API refuses. An Express API gates the same flag with a rule `{ match: '/api/reports/**', featureFlag: 'reports' }` or `requireFlag('reports')` from `@nebulr-group/bridge-express` (`bridge guide express feature-flags`); a NestJS API with `@RequireFlag('reports')` (`bridge guide nestjs feature-flags`). The browser calls it with `bridgeFetch`, which carries the token and opens the upgrade dialog on a `402 FEATURE_NOT_IN_PLAN`.

## The standard flags

Bridge keeps these flags for every app, and the package's own screens gate on them. Their rules are the developer's to change.

| Flag | On means | Used by |
|---|---|---|
| `bridge-billing-manage` | may choose a plan and open the billing portal (default rule `bridge:privileges contains billing:manage`) | the plan picker, the portal button, the upgrade dialog, the profile menu's Subscription row |
| `bridge-team-manage` | may invite, change roles and remove members (default rule `bridge:privileges contains users:write`) | the team panel, the profile menu's Team row |
| `bridge-app-active` | the workspace may use the app (default rule `bridge:billing.entitlement.app_active eq true`) | the paywall: while it is off, signed-in people go to the plan page |
| `bridge-audit-read` | may read the workspace's activity | the team panel's Activity tab |

`provideBridge({ flags: { billingManage, teamManage, appActive, auditRead } })` names other flags instead. `canManageBilling()` and `canManageTeam()` give the first two as signals, for your own screens.

## Create the flag and its rule

Who should get the feature (everyone, a share, a plan, a privilege, named people) is the developer's decision: ask, then create the flag. Create it before the code reads it.

| | MCP | CLI 1.0 |
|---|---|---|
| Create, with a rule | `create_feature_flag` (`key`, `valueType`, `state: "on-with-rule"`, `rule`) | `bridge flag create <key> --when "<attribute> <operator> <value>"` |
| Read | `get_flag`, `list_feature_flags` | `bridge flag get <key>`, `bridge flag list` |
| Change the rule | `update_feature_flag` | `bridge flag rule add <key> --when "…"`, `bridge flag rule set <key> --rule-file rule.json`, `bridge flag rule clear <key>` |
| On, off, back | `toggle_feature_flag` | `bridge flag on <key>`, `bridge flag off <key>` (the kill switch, keeps the rule), `bridge flag restore <key>` |
| Who gets it, for given facts | `evaluate_feature_flag` | `bridge flag eval <key> --context '{"bridge:billing.entitlement.analytics":true}'` |
| Later, at a time | `set_flag_schedule` | `bridge flag schedule set <key> --at <time> --state on` |

A flag has three states: `off` (everyone gets the off value), `on` (everyone gets the on value) and `on-with-rule` (the rule decides). A rule is ordered branches of AND-ed conditions; the first match wins and everyone else gets the off value. `--when` builds a one-branch rule; repeat it to AND conditions, add `--rollout <percent>` for a share. A share under 100 needs an identity, which a signed-in person has.

The facts a rule may read, from the token and Billing:

| Attribute | Means |
|---|---|
| `privileges` (`bridge:privileges`) | the person's privileges; use `contains`, e.g. `privileges contains users:write` |
| `bridge:billing.entitlement.<feature>` | the workspace's plan includes the feature: `eq true` |
| `user.email` (`bridge:email`), `user.id` (`bridge:user`) | named people |
| `tenant.id` (`bridge:workspace`) | named workspaces |
| your hints | values from the hints functions (`provideBridge({ hints })`, `bridgeSession({ hints })`), or a page's `setHints` |

- **A feature a plan sells**: list it on the plan (`bridge plan feature add <plan> <feature>`, MCP `add_plan_feature`) and rule the flag `bridge:billing.entitlement.<feature> eq true`. The rule never names a plan, so changing what a plan sells is one edit on the plan.
- **Who someone is**: a privilege rule (`privileges contains reports:read`). Read the app's real roles and privileges first (`bridge role list`, `bridge privilege list`; MCP `list_roles`, `list_privileges`). A role rule is for when the developer means the role itself.

## Troubleshooting

- The flag never turns on: `bridge flag get <key>` (MCP `get_flag`) shows its state and rule; `bridge flag eval <key> --context '…'` (MCP `evaluate_feature_flag`) with the person's facts shows what the rule gives.
- On for some and not others: the rule reads something the person lacks; look at their privileges (`bridge member get <member>`) or the plan's features (`bridge plan get <plan>`).
- A signed-out visitor never sees it: it has a rule. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A visitor gets the fallback until they sign in.
