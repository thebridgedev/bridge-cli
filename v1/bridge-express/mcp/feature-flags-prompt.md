# Bridge Express 1.0 — Feature flags

You are gating Express routes and behaviour with Bridge flags, using `@nebulr-group/bridge-express` 1.0. The server is where a gate is enforced: anyone can call the API directly, so the flag check lives on the route. The frontend asks the same flags to show or hide the matching UI. If the middleware is not set up yet, do `bridge guide express` (MCP: `get_integration_guide topic=integration framework=express`) first; flags need nothing beyond that setup.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`requireQuota` on the backend: `bridge guide express billing`), and **permission on one specific record** stays in app code ("only the author edits their post").

A flag Bridge has no result for is off (or gives the fallback you pass), so gates fail closed.

## Decide first — which surface?

| You are gating | Use |
|---|---|
| A whole route, for people and keys | a rule `{ match, featureFlag: 'key' }` in `bridgeMiddleware` |
| One route, for people | `requireFlag('key')` in the route, after the middleware |
| Several flags | `featureFlag: { any: ['a', 'b'] }` or `{ all: [...] }` (also `requireFlag({ all: [...] })`) |
| A check inside a handler | `bridge.require(req, { featureFlag: 'key' })` |
| A value inside the handler (a page size, a variant) | `(await bridge.flags.forRequest(req)).get('key', fallback)` |
| Code with no request, for anyone (startup, a public job) | `bridge.flags.forVisitor()`: flags with no rule only (any rule waits for sign-in) |
| A scheduled job or admin task for one workspace | `bridge.flags.forWorkspace(workspaceId)` and `bridge.quota(metric, { workspace })`, with the app key |

A key reaches a route only through a rule's `featureFlag` (or `bridge.require` on a route a rule makes public): the middleware decides before the route runs and cannot see a `requireFlag` further down (auth guide).

## Gate a route

```ts
import express from 'express';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer, requireFlag } from '@nebulr-group/bridge-express';

const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
    { match: '/reports/**', featureFlag: 'reports' },
  ],
});

const app = express();
app.use(bridge);
app.use(express.json());

app.get('/reports/monthly', (req, res) => res.json(monthlyFor(bridge.actorOf(req)!)));
app.post('/exports', requireFlag({ all: ['reports', 'reports-export'] }), (req, res) => res.json(startExport(bridge.actorOf(req)!)));

app.use(bridgeErrorHandler());
```

The first rule whose `match` fits the request's path decides; adding a flag to a path that already has a rule is an edit of that rule, not a new one.

### The refusals

| Status | `code` | When |
|---|---|---|
| `402` | `FEATURE_NOT_IN_PLAN` | A plan feature (or a used-up limit) keeps the flag off: an upgrade would turn it on. `fix` is the middleware's `manageRoute` (default `/subscription`). The body is also an RFC 9457 problem (`urn:bridge:problem:entitlement-missing` or `urn:bridge:problem:limit-reached`). |
| `403` | `FEATURE_OFF` | Any other reason the flag is off for this caller: the rule, a rollout, switched off, or Bridge could not answer. |

Both name the `flag`. The frontend plugin's `bridgeFetch` opens the upgrade dialog on the `402`; nothing to add on the server.

## Read values and reasons

```ts
app.get('/home', async (req, res, next) => {
  try {
    const flags = await bridge.flags.forRequest(req);   // the caller's results, read once per request
    res.json({
      hero: flags.get('home-hero', 'classic'),          // the value, or the fallback
      beta: flags.enabled('beta'),                      // off unless Bridge said on
    });
  } catch (error) {
    next(error);
  }
});
```

`flags.reason('beta')` gives why a flag is what it is (`{ reason, why, entitlement }`). `bridge.enabled(req, 'beta')` reads one boolean flag. A value whose type does not match the fallback gives the fallback.

## Configure the flag and its rule

The flag's rule is where "why" lives. Who should get a feature (everyone, a share, a plan, named workspaces) is the developer's decision: ask, then create the flag before the code reads it.

| | MCP | CLI 1.0 |
|---|---|---|
| Create, with a rule | `create_feature_flag` (`key`, `valueType`, `state: "on-with-rule"`, `rule`) | `bridge flag create <key> --when "<attribute> <operator> <value>"` |
| Read | `get_flag`, `list_feature_flags` | `bridge flag get <key>`, `bridge flag list` |
| Change the rule | `update_feature_flag` | `bridge flag rule add <key> --when "…"`, `bridge flag rule set <key> --rule-file rule.json` |
| On, off, back | `toggle_feature_flag` | `bridge flag on <key>`, `bridge flag off <key>` (keeps the rule), `bridge flag restore <key>` |
| Who gets it, for given facts | `evaluate_feature_flag` | `bridge flag eval <key> --context '{"privileges":["reports:read"]}'` |
| Later, at a time | `set_flag_schedule` | `bridge flag schedule set <key> --at <time> --state on` |

```bash
bridge flag create reports --when "privileges contains reports:read"
bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"
bridge flag create new-editor --when "privileges contains notes:write" --rollout 25
bridge flag create reports-page-size --type number --on-value 50 --off-value 20
```

Signed-out visitors see only flags with no rule; any rule waits for sign-in. A flag on for everyone can be read by anyone, so keep secrets, customer names and plan names out of flag keys and values.

Rules read the caller as Bridge knows them (`privileges`, `user.*`, `tenant.*`) and the workspace's billing (`bridge:billing.entitlement.<feature>`, `bridge:billing.quota.<metric>.limit`, `.used`, `.remaining`). A feature a plan sells is listed on the plan (`bridge plan feature add <plan> <feature>`, MCP `add_plan_feature`) and the flag's rule names `bridge:billing.entitlement.<feature> eq true`, never a plan. Read the app's real roles and privileges before writing a privilege rule (`bridge role list`, `bridge privilege list`; MCP `list_roles`, `list_privileges`). Never pass a fact the caller supplied as if it were true.

## How the server stays current

There is nothing to keep current. For each request the middleware asks Bridge for the caller's results, once, and every read in that request shares the answer. A flag turned off, a rule changed or a plan upgraded in Bridge applies from the next request: no restart, no cache to clear. Bridge sends no webhook for flag changes, and the server needs none.

- **Signed-in callers and keys:** asked per request, never kept across requests.
- **Visitors** (a public route with no credential, or `flags.forVisitor()`): signed-out visitors see only flags with no rule; any rule waits for sign-in.
- **A long-running job:** ask again at each unit of work instead of keeping one `FlagSet` for the job's life.
- **When Bridge cannot answer:** every flag gives its fallback, so a gate stays closed (`403 FEATURE_OFF`).

## Flags on a public route

A signed-out visitor gets every flag that is on for everyone or on with no rule. Signed-out visitors see only flags with no rule; any rule waits for sign-in. That holds for every rule, whatever it reads (a privilege, role, user, workspace, plan, country or email, a segment or a percentage rollout). On a public route any other flag is absent: a gate on it refuses and a read gives its fallback.

```ts
// rules: [{ match: '/banner', public: true }]
app.get('/banner', async (req, res) => {
  const flags = await bridge.flags.forRequest(req);
  res.json({ show: flags.enabled('signup-banner') });
});
```

For code with no request: `bridge.flags.forVisitor()` gives the same flags a visitor gets.

## A scheduled job: one workspace, no request

A job that serves many workspaces reads each one with the app key. The results are the key's: rules on the workspace's plan and the key's privileges apply, rules on a person never match.

```ts
async function nightly() {
  for (const workspaceId of await workspaces.ids()) {
    const flags = await bridge.flags.forWorkspace(workspaceId);
    if (!flags.enabled('export-csv')) continue;
    const seats = await bridge.quota('seats', { workspace: workspaceId });
    if (seats !== null && seats.used >= seats.limit) await remindToUpgrade(workspaceId);
  }
}
```

Each answer is kept 30 seconds per workspace (`workspaceReadsTtlMs`, a `createBridgeServer` option). While Bridge cannot answer, every flag gives its fallback, so the job fails closed.

## The standard flags

Bridge keeps these flags for every app; the frontend plugins' own screens gate on them, and routes behind the same features gate on them too. Their rules are the developer's to change.

| Flag | On means | Default rule |
|---|---|---|
| `bridge-billing-manage` | may choose a plan and open the billing portal | `bridge:privileges contains billing:manage` |
| `bridge-team-manage` | may invite, change roles and remove members | `bridge:privileges contains users:write` |
| `bridge-app-active` | the workspace may use the app (it has a plan, or the app sells none) | `bridge:billing.entitlement.app_active eq true` |
| `bridge-audit-read` | may read the workspace's activity | `bridge flag get bridge-audit-read` shows it |

## Troubleshooting

- **Always `403 FEATURE_OFF`:** `bridge flag get <key>` shows the state and rule; `bridge flag eval <key> --context '<the caller's facts as JSON>'` (MCP `evaluate_feature_flag`) shows what the rule gives them.
- **A rule never matches:** `match` is the request's path, with any mount prefix (`/api/reports/**`), never a route pattern with `:id`.
- **A key is refused `403 KEY_ROUTE_NOT_OPEN`:** the route has no rule with `featureFlag`; a `requireFlag` in the route does not let a key in.
