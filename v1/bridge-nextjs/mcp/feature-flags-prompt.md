# Bridge Next.js — Feature Flags (bridge-nextjs 1.0)

You are adding **feature flags** to a Next.js app (App Router) that uses `@nebulr-group/bridge-nextjs` 1.0. The goal: a page, a link, a button, a route handler or a value is controlled by a switch in Bridge, changed without a redeploy. If Bridge is not set up in the project yet, do steps 1 to 3 of `bridge guide nextjs` first (MCP: `get_integration_guide topic=integration framework=nextjs`): the install, the three settings and the five files. Flags run on exactly that: `<BridgeBootstrap>` loads them in the browser, and the proxy and `instrumentation.ts` give the server its flags, a signed-out visitor's too. Nothing after step 3 (signing out, your own route handlers, the look) is needed for flags. When the developer asked for flags only, every page that was open before stays open: give each a `public: true` rule, so adding flags puts no page behind sign-in.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, a route handler: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` and `useQuota` in the browser, a held unit on the server: `bridge guide nextjs billing`), and **permission on one specific record** stays in app code ("only the author edits their post").

The browser shows or hides with the surfaces below; the server enforces the same flag on every call. A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Choose the surface first

Every case is already solved by the package. Do not subscribe to the flag results by hand or probe whether they have loaded.

| What you are gating | Use | Where |
|---|---|---|
| **A whole page**: it must not render while the flag is off | a rule `{ match, featureFlag, redirectTo }` | `rules.ts`, the one array `<BridgeBootstrap>` and the proxy share |
| **Markup**: a button, a panel, a nav link | `<FeatureFlag flagKey>` | any component, server or client |
| **A value or behaviour**: a string, number or JSON flag, or a boolean in script | `useFlag(key, fallback)` | a client component |
| **A route handler** | `withBridge(handler, { featureFlag })` | `app/api/…/route.ts` |
| **A server component or server action** | `bridge.enabled(request, key)`, `bridge.flags.forRequest(request)` | the server code |

Gating a page inside its component is the common mistake: the page still renders and then has to leave. The rule decides in the proxy, before anything renders, and again in the browser.

## Gate a whole page

```ts
// rules.ts
export const rules = [
  { match: '/', public: true },
  { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
  { match: '/reports/*', featureFlag: 'reports', redirectTo: '/' },
  { match: '/admin', featureFlag: { all: ['admin-area', 'reports'] } },
];
```

- The first rule whose `match` fits decides. `match` is a path string; `*` stands for any run of characters. Keep it a string, never a `RegExp` (the layout is a server component, and the proxy reads the same array).
- `featureFlag` takes `'key'`, `{ any: [...] }` or `{ all: [...] }`. While it is off, the person goes to `redirectTo` (default: `auth.afterSignIn` when signed in, else sign-in).
- A rule may carry `public: true` and `featureFlag` together: no session needed, and the page still closes while the flag is off. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A flag on for everyone can be read by anyone, so keep secrets, customer names and plan names out of flag keys and values.
- In the browser the guard runs again when the session or the flags change, so a flag turned off in Bridge closes an open page within about a second.
- Adding a flag to a path that already has a rule is an edit of that rule, not a new one.

## Gate markup

```tsx
import { FeatureFlag } from '@nebulr-group/bridge-nextjs';

<FeatureFlag flagKey="reports">
  <a href="/reports">Reports</a>
</FeatureFlag>
```

| Prop | Type | What it does |
|---|---|---|
| `flagKey` | `string` | The flag key (`key` is React's own prop) |
| `defaultValue` | `T` | The value while there is no result |
| `children` | nodes, or `(value) => nodes` | Rendered while the flag is on |
| `fallback` | nodes, or `(value, { reason, entitlement, why, openUpgrade }) => nodes` | Rendered while it is off. `reason` is `'plan'` when the workspace's plan lacks the feature the rule names, `'off'` otherwise, `undefined` while loading; `openUpgrade()` opens the upgrade dialog |
| `upgrade` | `boolean` | With no `fallback`: when the plan is the reason, a small upgrade prompt in its place |
| `messages` | `BridgeMessages` | Wording of the upgrade prompt |

A function as `children` or `fallback` needs a client component (`'use client'`):

```tsx
'use client';
import { FeatureFlag } from '@nebulr-group/bridge-nextjs';

export function ReportsArea() {
  return (
    <FeatureFlag
      flagKey="reports"
      fallback={(_value, { reason, openUpgrade }) =>
        reason === 'plan' ? <button onClick={openUpgrade}>Upgrade for reports</button> : null}
    >
      <Reports />
    </FeatureFlag>
  );
}
```

## Values and behaviour in a client component

```tsx
'use client';
import { useFlag } from '@nebulr-group/bridge-nextjs';

const reports = useFlag('reports');          // reports.value, reports.reason
const theme = useFlag('theme', 'light');     // a string flag, with its fallback
```

`flags` is the store of every result and `flagsStatus` says whether they have loaded (read them with `useStore`; for a loading state only, never to work around a gate). Values a rule may read (hints, such as `betaEnrolled`) that decide a route come from the two hints functions: on the server `bridgeMiddleware({ rules, hints: async (request, actor) => ... })` (`actor` null for a visitor; called at most once per request before React, possibly on the edge, so keep it quick and cache per workspace; give it to `register({ hints })` too so route handlers and `bridge.require` use it), in the browser `<BridgeBootstrap hints={async ({ workspace }) => ...}>` (`workspace` is `{ id }`, or null for a visitor; called before the first flag load and at every workspace switch). `getBridge().flags.setHints(...)` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided on the server with the server's hints. Who the person is always comes from their token, never from a hint; keys starting with `bridge:` are left out. A visitor's hints change no answer: signed-out visitors see only flags with no rule, and any rule waits for sign-in. Example: the flag `dashboard-preview` with the rule `betaEnrolled eq true`, and the server hints `{ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }`. If a hints function throws or takes longer than `hintsTimeoutMs` (2000), the route is decided without the app's hints (it stays closed).

## On the server

A route handler, with the flag that lets callers in:

```ts
// app/api/reports/route.ts
import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const GET = withBridge(async (request, { actor }) => Response.json(await reportsFor(actor!.workspaceId)), { featureFlag: 'reports' });
```

Without a caller it answers `401`; while the flag is off for them `403 FEATURE_OFF`, or `402 FEATURE_NOT_IN_PLAN` when the plan is why. The flag is also what lets an app key in: a key on a route no flag gates is refused unless the route is public. The browser calls the handler with `bridgeFetch`, which carries the token.

A server component or server action reads flags for the request the proxy passed on:

```tsx
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

export default async function Dashboard() {
  const request = { headers: await headers() };
  const showReports = await bridge.enabled(request, 'reports');
  const flags = await bridge.flags.forRequest(request);   // every result: flags.enabled(key), flags.get(key, fallback)
  return showReports ? <ReportsCard /> : null;
}
```

For code with no request (a scheduled job): `bridge.flags.forWorkspace(workspaceId)`; for a signed-out visitor's flags: `bridge.flags.forVisitor()`.

## The standard flags

Bridge keeps these flags for every app, and the package's own screens gate on them. Their rules are the developer's to change.

| Flag | On means | Default rule |
|---|---|---|
| `bridge-billing-manage` | may choose a plan and open the billing portal | `bridge:privileges contains billing:manage` |
| `bridge-team-manage` | may invite, change roles and remove members | `bridge:privileges contains users:write` |
| `bridge-app-active` | the workspace may use the app; off sends signed-in people to the plan page | `bridge:billing.entitlement.app_active eq true` |

`flags={{ billingManage, teamManage, appActive }}` on `<BridgeBootstrap>` names other flags instead. `canManageBilling()` and `canManageTeam()` give the first two as stores, for your own screens.

## Create the flag and its rule

Who should get the feature (everyone, a share, a plan, a privilege, named people) is the developer's decision: ask, then create the flag. Create it before the code reads it.

| | MCP | CLI 1.0 |
|---|---|---|
| Create, with a rule | `create_feature_flag` (`key`, `valueType`, `state: "on-with-rule"`, `rule`) | `bridge flag create <key> --when "<attribute> <operator> <value>"` |
| Read | `get_flag`, `list_feature_flags` | `bridge flag get <key>`, `bridge flag list` |
| Change the rule | `update_feature_flag` | `bridge flag rule add <key> --when "…"`, `bridge flag rule set <key> --rule-file rule.json`, `bridge flag rule clear <key>` |
| On, off, back | `toggle_feature_flag` | `bridge flag on <key>`, `bridge flag off <key>` (the kill switch, keeps the rule), `bridge flag restore <key>` |
| Who gets it, for a given person | `evaluate_feature_flag` | `bridge flag eval <key> --context '{"bridge:billing.entitlement.analytics":true}'` |
| Later, at a time | `set_flag_schedule` | `bridge flag schedule set <key> --at <time> --state on` |

A flag has three states: `off` (everyone gets the off value), `on` (everyone gets the on value) and `on-with-rule` (the rule decides). A rule is ordered branches of AND-ed conditions; the first match wins and everyone else gets the off value. `--when` builds a one-branch rule; repeat it to AND conditions, add `--rollout <percent>` for a share. A share under 100 needs an identity, which a signed-in person has.

The facts a rule may read, from the token and Billing:

| Attribute | Means |
|---|---|
| `privileges` (`bridge:privileges`) | the person's privileges; use `contains`, e.g. `privileges contains users:write` |
| `bridge:billing.entitlement.<feature>` | the workspace's plan includes the feature: `eq true` |
| `user.email` (`bridge:email`), `user.id` (`bridge:user`) | named people |
| `tenant.id` (`bridge:workspace`) | named workspaces |
| your hints | values from the hints functions (`bridgeMiddleware({ hints })`, `<BridgeBootstrap hints>`), or a page's `setHints` |

- **A feature a plan sells**: list it on the plan (CLI `bridge plan feature add <plan> <feature>`, MCP `add_plan_feature`) and rule the flag `bridge:billing.entitlement.<feature> eq true`. The rule never names a plan, so changing what a plan sells is one edit on the plan.
- **Who someone is**: a privilege rule (`privileges contains reports:read`). Read the app's real roles and privileges first (CLI `bridge role list`, `bridge privilege list`; MCP `list_roles`, `list_privileges`). A role rule is for when the developer means the role itself.

## When a flag does not do what the developer expects

- It never turns on: its state and rule (CLI `bridge flag get <key>`, MCP `get_flag`), and what the rule gives for the person's facts (CLI `bridge flag eval <key> --context '…'`, MCP `evaluate_feature_flag`).
- On for some and not others: the rule reads something the person lacks, such as a privilege or a plan feature.
- A signed-out visitor never sees it: it has a rule. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A visitor gets the fallback until they sign in.
