# Bridge React — Feature Flags (bridge-react 1.0)

You are adding **feature flags** to a React app that uses `@nebulr-group/bridge-react` 1.0. The goal: a page, a link, a button or a value is controlled by a switch in Bridge, changed without a redeploy. If Bridge is not set up in the project yet, do `bridge guide react` (MCP: `get_integration_guide topic=integration framework=react`) first; flags need nothing beyond that setup.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` and `useQuota` in the browser, a held unit on the server: `bridge guide react billing`), and **permission on one specific record** stays in app code ("only the author edits their post").

The browser shows or hides with the surfaces below; the app's API enforces the same flag on every call (`@RequireFlag` in a NestJS backend: `bridge guide nestjs feature-flags`; `server.require(request, { featureFlag })` on any other JavaScript server: `bridge guide javascript server`). A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Choose the surface first

Every case is already solved by the package. Do not subscribe to the flag results by hand or probe whether they have loaded.

| What you are gating | Use | Where |
|---|---|---|
| **A whole route**: the page must not open while the flag is off | a route rule `{ match, featureFlag, redirectTo }` | the `rules` on `<BridgeBootstrap>` |
| **Markup**: a button, a panel, a nav link | `<FeatureFlag flagKey>` | the component |
| **A value or behaviour**: a string, number or JSON flag, or a boolean in script | `useFlag(key, fallback)` (a hook) or `flag(key, fallback)` (a store, outside React) | the component or a module |
| **An endpoint** | the backend's flag check | the app's API |

Gating a route inside the page component is the common mistake: the page still loads and then has to leave. The route rule runs before the route renders.

## Gate a whole route

```tsx
const rules = [
  { match: '/', public: true },
  { match: '/reports', featureFlag: 'reports', redirectTo: '/' },
  { match: /^\/admin(\/|$)/, featureFlag: { all: ['admin-area', 'reports'] } },
];

<BridgeBootstrap issuer={import.meta.env.VITE_BRIDGE_ISSUER} rules={rules} location={useLocation()} navigate={useNavigate()}>
```

- The first rule whose `match` fits decides. `match` is an exact path, a path with `*` (any run of characters), or a `RegExp`.
- `featureFlag` takes `'key'`, `{ any: [...] }` or `{ all: [...] }`. While it is off, the person goes to `redirectTo` (default: `auth.afterSignIn` when signed in, else sign-in).
- A rule may carry `public: true` and `featureFlag` together: no session needed, and the page still closes while the flag is off. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A flag on for everyone can be read by anyone, so keep secrets, customer names and plan names out of flag keys and values.
- The guard runs again when the session or the flags change, so a flag turned off in Bridge closes an open page within about a second.
- Adding a flag to a path that already has a rule is an edit of that rule, not a new one.
- Keep the array outside the component (or memoise it).

## Gate markup

```tsx
import { FeatureFlag } from '@nebulr-group/bridge-react';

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

```tsx
<FeatureFlag
  flagKey="reports"
  fallback={(_value, { reason, openUpgrade }) =>
    reason === 'plan' ? <button onClick={openUpgrade}>Upgrade for reports</button> : null}
>
  <Reports />
</FeatureFlag>
```

## Values and behaviour in script

```tsx
import { useFlag } from '@nebulr-group/bridge-react';

const reports = useFlag('reports');          // reports.value, reports.reason
const theme = useFlag('theme', 'light');     // a string flag, with its fallback
```

Outside a component, `flag(key, fallback)` is the same as a store (`subscribe`). `flags` is the store of every result and `flagsStatus` says whether they have loaded (`useStore(flagsStatus)`; for a loading state only, never to work around a gate). Values a rule may read (hints, such as `betaEnrolled`) that decide a route come from `<BridgeBootstrap hints={async ({ workspace }) => ...}>` (`workspace` is `{ id }`, or null for a visitor; called before the first flag load and at every workspace switch; fixed values work too and go with the first load). A route whose data needs protecting is decided by your server's API with its own hints (`bridge.flags.forRequest(request, hints)` in auth-core's server). `getBridge().flags.setHints(...)` is for things that change on a page and never affects a route rule. Browser hints can be changed by the visitor, so a route that protects data is decided on the server with the server's hints. Who the person is always comes from their token, never from a hint; keys starting with `bridge:` are left out. A visitor's hints change no answer: signed-out visitors see only flags with no rule, and any rule waits for sign-in. Example: the flag `dashboard-preview` with the rule `betaEnrolled eq true`, and the server hints `{ betaEnrolled: actor?.workspaceId ? await db.isBetaEnrolled(actor.workspaceId) : false }`. If a hints function throws or takes longer than `hintsTimeoutMs` (2000), the route is decided without the app's hints (it stays closed).

## On your server

The React app runs in the browser, so the API it calls enforces the flag. The browser calls it with `bridgeFetch`, which carries the token.

- **NestJS**: `@RequireFlag('reports')` on the handler, from `@nebulr-group/bridge-nestjs@alpha` (`bridge guide nestjs feature-flags`).
- **Express**: `@nebulr-group/bridge-express@alpha` (`bridge guide express`).
- **Any other JavaScript server**: `await server.require(request, { featureFlag: 'reports' })` from `@nebulr-group/bridge-auth-core/server` (`bridge guide javascript server`).

Without a caller the server answers `401`; while the flag is off for them `403`, or `402` when the plan is why.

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
| your hints | values from `<BridgeBootstrap hints>`, or a page's `setHints` |

- **A feature a plan sells**: list it on the plan (CLI `bridge plan feature add <plan> <feature>`, MCP `add_plan_feature`) and rule the flag `bridge:billing.entitlement.<feature> eq true`. The rule never names a plan, so changing what a plan sells is one edit on the plan.
- **Who someone is**: a privilege rule (`privileges contains reports:read`). Read the app's real roles and privileges first (CLI `bridge role list`, `bridge privilege list`; MCP `list_roles`, `list_privileges`). A role rule is for when the developer means the role itself.

## When a flag does not do what the developer expects

- It never turns on: its state and rule (CLI `bridge flag get <key>`, MCP `get_flag`), and what the rule gives for the person's facts (CLI `bridge flag eval <key> --context '…'`, MCP `evaluate_feature_flag`).
- On for some and not others: the rule reads something the person lacks, such as a privilege or a plan feature.
- A signed-out visitor never sees it: it has a rule. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A visitor gets the fallback until they sign in.
