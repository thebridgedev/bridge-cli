# Bridge Express 1.0 — Authentication & access

How `@nebulr-group/bridge-express` 1.0 decides who may call a route: the middleware checks the credential, a flag decides who gets the route, and app code decides about one specific record. It accepts and refuses exactly what `@nebulr-group/bridge-nestjs` 1.0 does. If the middleware is not set up yet, do `bridge guide express` (MCP: `get_integration_guide topic=integration framework=express`) first.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`requireQuota` on the backend, `<QuotaGate>` in the browser), and **permission on one specific record** stays in app code ("only the author edits their post").

In Express, a route is gated by a rule with `featureFlag`, by `requireFlag('…')` in the route, or by `bridge.require(req, { featureFlag: '…' })` in the handler.

## Decide first

| You want | Use |
|---|---|
| Every route needs a signed-in caller unless marked | `app.use(bridge)` (the default `defaultAccess: 'protected'`) and `{ match, public: true }` rules for the exceptions |
| Only one router protected | `router.use(bridge)` on that router |
| Some people get a route, others do not | a rule `{ match, featureFlag: 'key' }` or `requireFlag('key')` in the route; the flag's rule names the privilege, plan feature or rollout |
| Keys may call a route | a rule's `featureFlag` (a key never reaches a route no rule gates) |
| Only a person's token, or only a key | `bridge.require(req, { accept: 'jwt' })` / `{ accept: 'api_token' }` |
| One specific record ("only the author edits it") | App code, comparing the record's owner with `actor.personId` |

The Actor carries the caller's `role` and `privileges`, from the verified credential (a job and a key have no role): for display and your own choices, such as showing the role in a response. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and it can be changed in the dashboard without a code change.

## What the middleware checks

It reads `Authorization: Bearer <token>` (a person's access token; a job's token counts as a person's) or `x-api-key` (the app key, a person's key, or a workspace key, which names its workspace in `Bridge-Workspace`) and checks:

- the signature against the app's key set, the issuer, the audience and the expiry;
- the app's revocation list: an ended session, a removed member or a revoked key is refused within seconds, not when the token expires;
- writes (POST, PUT, PATCH, DELETE) against a list at most 30 seconds behind (`strictWrites`, on by default); `bridge.require(req, { strict: true })` does the same for a read.

A refused credential gets `401` with `WWW-Authenticate`. While Bridge cannot be checked the answer is `503`, never yes.

A signed-in person's write in a workspace that is not active (suspended, scheduled for deletion) is refused with `403` and Bridge's problem as the body, and in a workspace locked for payment with `402 BILLING_GATE_ENGAGED`. Reads go through. There is nothing to add for this.

## Rules

```ts
const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
    { match: '/webhooks/bridge', method: 'POST', public: true },
    { match: '/reports/**', featureFlag: 'reports' },
    { match: '/admin/*', featureFlag: { all: ['admin-tools', 'reports'] } },
  ],
});
```

| Key | What it does |
|---|---|
| `match` | The path: `*` is one segment, `**` any number. Case and a trailing slash are ignored; the path is decoded and repeated slashes collapsed before matching. |
| `method` | Limits the rule to one HTTP method. `GET` covers `HEAD` too (Express runs the GET handler for both). |
| `public` | Open to everyone. A credential that comes is still checked; one that does not check out is ignored, never trusted. |
| `featureFlag` | The flag (or `{ any: [...] }` / `{ all: [...] }`) that must be on for the caller. |

The first rule that matches decides. The middleware runs before Express picks a route, so `match` is the request's path (`/reports/2026/q4`), never a route's pattern (`/reports/:year/:q`). A rule with bridge-nestjs's old keys (`path`, `privilege`) or a GraphQL field (`graphqlField`) stops the server at start with a message saying what to write instead.

## Read the caller

```ts
app.get('/notes/:id', async (req, res, next) => {
  try {
    const actor = bridge.actorOf(req)!;
    // The workspace comes from the verified token; one record's owner is app code.
    res.json(await notes.findInWorkspace(actor.workspaceId!, req.params.id));
  } catch (error) {
    next(error);
  }
});
```

| Field | What it is |
|---|---|
| `kind` | `person`, `personal_key`, `service_account_key`, `app_key` or `job` |
| `id` | The person's, key's or job's id |
| `personId` | The person behind the call (also for a personal key), or null |
| `workspaceId` | The workspace the call acts in, or null when the credential names none |
| `sessionId`, `appId`, `standing` | The sign-in session, the app, the workspace's standing (`active`, …) |
| `email` | The person's email, or null for a key or a job |
| `role`, `privileges` | The person's role (null for a job and every key) and the caller's privileges, from the verified credential: for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once |

`bridge.actorOf(req)` is null on a public route nobody signed in to.

## Gate who gets a route with a flag

```ts
import { requireFlag } from '@nebulr-group/bridge-express';

app.get('/reports', requireFlag('reports'), (req, res) => res.json(reportsFor(bridge.actorOf(req)!)));
```

or, in one list, the rule `{ match: '/reports/**', featureFlag: 'reports' }`. A flag that is off answers `403 FEATURE_OFF`, or `402 FEATURE_NOT_IN_PLAN` when the workspace's plan is what keeps it off (feature-flags guide).

Create the flag with its rule. Who should get it is the developer's decision: ask first. Over MCP: `create_feature_flag`. From a terminal:

```bash
bridge flag create reports --when "privileges contains reports:read"
```

## `bridge.require`: a check inside a handler

The one server sign-in check, decided exactly as the middleware decides a route. It takes the keys of a rule:

```ts
app.get('/billing', async (req, res, next) => {
  try {
    const caller = await bridge.require(req, { accept: 'jwt', featureFlag: 'bridge-billing-manage' });
    res.json({ workspace: caller.workspaceId });
  } catch (error) {
    next(error); // bridgeErrorHandler() answers the refusal
  }
});
```

| Option | Default | |
|---|---|---|
| `accept` | `any` | `jwt` (a person or job), `api_token` (a key) or `any` (when both come, the token decides) |
| `featureFlag` | none | The flag that must be on. It is what lets a key in. |
| `public` | `false` | Resolves with null instead of `401` when no credential checks out |
| `strict` | on for writes | Checks against the tighter revocation-list limit |

It resolves with the caller, or throws a `BridgeRefusal` that `bridgeErrorHandler()` (after every route) answers with the right status and body. On Express 5 a rejected async handler reaches the error handler without the `try`.

## Keys

A key is protected by default. On a route no flag gates, a key is refused with `403 KEY_ROUTE_NOT_OPEN`, unless the route is public. The flag's rule says which keys get in (their privileges), the same way it says which people do. **Put a key's gate in `rules`** (`featureFlag`): the middleware decides before the route runs, so it cannot see a `requireFlag` further down the route. On a route a rule makes public, `bridge.require(req, { featureFlag })` in the handler does the same.

```ts
rules: [{ match: '/import', method: 'POST', featureFlag: 'import' }]  // flag rule: privileges contains import:write, which the key holds
```

Keys for other callers are made by the developer, in the Bridge dashboard or with `bridge key create --name "<what for>" --privilege <privilege>` in their own terminal: it shows the secret once, so never run it yourself. `bridge key list` lists the keys (never their secrets) and `bridge key revoke <id>` revokes one (refused within seconds); over MCP: `list_api_tokens`, `revoke_api_token`. A person's request is not affected by any of this.

## Public routes

`public: true` in a rule opens a route to everyone, keys included. A public route still reads flags: only flags marked public (`bridge flag create <key> --public`, or `bridge flag update <key> --public`) give a result; every other flag gives its fallback. A webhook receiver is public and checked by its signature instead (team guide).

## Sign-in itself happens in the frontend

The backend never shows a sign-in page and never handles a password. People sign in in the frontend (`bridge guide svelte`, `bridge guide angular`, `bridge guide nextjs`, `bridge guide react`), which sends their access token to this API. Which sign-in methods exist is app configuration and the developer's choice: over MCP `update_auth_methods`, from a terminal `bridge auth methods enable <method>`.
