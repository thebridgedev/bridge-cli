# Bridge on your own server — auth-core 1.0 (`/server`)

You are protecting a JavaScript server (Node, Bun, Deno, an edge function; Hono, Fastify, plain `fetch` handlers) with **The Bridge**. Use `@nebulr-group/bridge-auth-core/server`. For a NestJS app use `@nebulr-group/bridge-nestjs@alpha` instead (`bridge guide nestjs`), which wraps the same checks in guards and decorators; for Express `@nebulr-group/bridge-express@alpha` (`bridge guide express`), and for Next.js route handlers `@nebulr-group/bridge-nextjs@alpha` (`bridge guide nextjs`).

**The server enforces; the browser shows or hides.** Whatever the browser gates with a flag or a plan limit, the endpoint behind it checks again here, so a direct call with curl gets the same answer as the page.

Read how roles, plans, limits and flags fit together before setting any of them up: `bridge guide fit-together` (MCP `get_integration_guide topic=fit-together`).

## 1. Install and settings

```bash
npm install @nebulr-group/bridge-auth-core@alpha
```

| Setting | What | Where it comes from |
|---|---|---|
| `BRIDGE_ISSUER` | The app's issuer, the same one the browser uses | `bridge app get` (or the `.env` `bridge app setup` wrote); MCP `get_environment_info` |
| `BRIDGE_APP_KEY` | The app's secret key, for counting usage, reading limits and server-side flag discovery. Server only, never in a browser bundle | A one-time code: `bridge key code` (MCP `create_integration_key_code`) returns it with a command; run that command in the project, and it writes `BRIDGE_APP_KEY` into the env file and prints only "saved". The key holds what counting, limits and flag discovery need. Never read or print it |

There is no API base URL setting. Everything is read from the issuer's metadata.

```ts
// server/bridge-server.ts
import { createBridgeServer } from '@nebulr-group/bridge-auth-core/server';

export const bridge = createBridgeServer({ issuer: process.env.BRIDGE_ISSUER!, appKey: process.env.BRIDGE_APP_KEY });
```

One instance per process. It refuses to start in a browser with an app key, and a browser build of `./server` fails.

## 2. Check who calls

```ts
import { BridgeRefusal } from '@nebulr-group/bridge-auth-core/server';

export async function handle(request: Request): Promise<Response> {
  let actor;
  try {
    actor = await bridge.require(request, { featureFlag: 'reports' }); // Authorization: Bearer <token>, or x-api-key
  } catch (error) {
    if (error instanceof BridgeRefusal) return error.response();
    throw error;
  }
  // actor: { kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }
}
```

- `require(request, { accept?, featureFlag?, public? })` is the one sign-in check, the same in every Bridge package: it answers exactly as a NestJS backend does. `accept` is `jwt` (a person's or a job's token), `api_token` (a key) or `any` (the default; when both come, the token decides). `featureFlag` is the flag the route needs, and what lets a key in: a key on a route with no `featureFlag` that is not `public: true` gets `403 KEY_ROUTE_NOT_OPEN`. A flag that is off gives `403 FEATURE_OFF` (or `402 FEATURE_NOT_IN_PLAN` when the plan is why). `public: true` opens the route and gives null when no credential came.
- A `BridgeRefusal` carries the status, body and headers to answer; `response()` gives them as a `Response`.
- The lower-level calls: `bridge.verify(request)` checks the credential only, with no route rules.
- `verify` throws a `BridgeError`: 401 for no or a bad credential, 503 while Bridge cannot be checked. A check that could not be made is never a yes.
- `bridge.check(request)` is the same without throwing: `{ ok: true, actor }` or `{ ok: false, error }`.
- **Revocation within seconds.** The server follows the app's revocation list: an ended session, a removed member or a revoked key is refused within seconds. For writes and sensitive actions pass `{ strict: true }` for a tighter limit (`strictLagMs`, 30 s by default).
- **Writes in a workspace not in good standing.** For a write (any method but GET, HEAD, OPTIONS) by a signed-in person, a suspended workspace is refused with 403 (`workspace-not-active`) and one locked for payment with 402 (`billing-locked`); `error.problem` is the RFC 9457 body to send back. Pass `{ method }` when your request object has none.
- **Role and privileges in the Actor.** `actor.role` and `actor.privileges` come from the verified credential (a job and a key have no role), for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and it can be changed in the dashboard without a code change.
- `actor.workspaceId` scopes the data the request may touch. Record-level permission ("only the author edits it") stays in your code.

The low-level token checker is `@nebulr-group/bridge-auth-core/verifier`; you rarely need it.

## 3. Flags on the server

Every gate is a flag, on the server too. The flag's rule says why: a privilege, a plan feature (`bridge:billing.entitlement.<key>`) or a rollout.

```ts
const flags = await bridge.flags.forRequest(request);
if (!flags.enabled('exports')) return new Response(null, { status: 403 });
const limit = flags.get('export-rows', 1000);
```

- `forRequest` sends the caller's own credential and Bridge works out the results for it: rules on the person, the workspace, its plan and the key's privileges apply. A request with no credential, or one Bridge refuses or cannot answer, gets an empty set: every flag gives its fallback (gates fail closed).
- An app key acting for a workspace names it: `bridge.flags.forRequest(request, {}, { workspace })`.
- A public route (no one signed in): `bridge.flags.forVisitor()`. Signed-out visitors see only flags with no rule; any rule waits for sign-in. A visitor gets the flags that are on for everyone or on with no rule; every flag with a rule, whatever it reads (a privilege, role, user, workspace, plan, country or email, a segment or a percentage rollout), gives its fallback until they sign in.
- Hints a rule reads (`betaEnrolled eq true`) are facts the server looks up: `bridge.flags.forRequest(request, hints)`. Look them up once per request and cache per workspace. Who the person is always comes from the token; keys starting with `bridge:` are left out.
- A flag the plan does not include: `flags.reason('exports').entitlement` names the plan feature, so you can answer with an upgrade offer.

**How the server stays current.** It asks Bridge on each request, with the caller's credential, so a flag changed in the dashboard or with `bridge flag on|off|update` applies to the next request: there is nothing to refresh and no restart. `forVisitor` keeps an answer for `visitorFlagsTtlMs` (10 s by default; 0 asks every time). Browsers follow changes live (Live `flags.revision_changed`). Bridge sends no webhook when a flag changes, so do not build one: ask per request on the server, and let the browser client's Live updates redraw the page.

With `appKey`, a flag your code reads that Bridge has no result for is reported once per process and shows in the dashboard as found in code, switched off (the key saved with a one-time code holds `flags.discoveries:write`, which this needs).

## 4. Plan limits and usage

Numbers are plan limits, not flags. The developer sets them on the plan (`bridge plan limit set <plan> <limit>` or `bridge plan create … --limit`; MCP `set_plan_quota`). Metric names are lower case and dot-separated (`projects`, `exports.made`).

**Refuse over the limit on the handler that creates the thing.** Hold a unit first, so two requests never both get the last one:

```ts
import { isLimitReached, quotaExceededBody } from '@nebulr-group/bridge-auth-core/server';

try {
  const hold = await bridge.usage.hold(actor, 'projects', { decision: requestId });
  try {
    const project = await createProject();
    await hold.confirm();
    return Response.json(project, { status: 201 });
  } catch (error) {
    await hold.giveBack();
    throw error;
  }
} catch (error) {
  if (isLimitReached(error)) return Response.json(quotaExceededBody(error), { status: 402 }); // error.quota: { metric, limit, used }
  throw error; // Bridge unreachable: the limit could not be checked, so it is refused
}
```

- Count what happened ("count this"): `bridge.usage.count(actor, 'exports.made')`, sent in batches; a retried batch never counts twice.
- A gauge (how many exist now): `bridge.usage.set(actor, 'projects', 4)`.
- Read the limit and use on the server: `await bridge.usage.quota(actor, 'projects')` gives `{ used, limit, policy, … }`, or `null` when the plan sets no limit.
- A `metered` limit is never refused; the overage is billed.
- Short-lived processes call `await bridge.usage.flush()` before ending; `bridge.close()` flushes and stops. To survive a crash, pass `usageStore: fileUsageQueue({ dir })` from `@nebulr-group/bridge-auth-core/server/node`.

**Every path that creates the thing holds it**: each route, and also each MCP tool, job or worker that saves one (with `quantity` for several at once). An MCP tool builds the actor from its caller: `{ kind: caller.kind, id: caller.id, personId: caller.userId, workspaceId: caller.workspaceId, sessionId: caller.sessionId, appId: caller.appId, standing: caller.standing }`. Never save first and `usage.count` after for a metric a plan limits or prices: `count` never refuses.

All of this needs `appKey`; the key saved with a one-time code (section 1) holds the privilege it needs, `billing.usage:write`. The workspace whose plan applies is `actor.workspaceId`, or pass `{ workspace }`.

**Reading the workspace's plan on the server** is for showing or logging only. Whether something is open is a flag; how much is a limit. There is no payments code on the server: checkout runs in the browser client (`billing.choosePlan` on `createBridge`).

## 5. Managing Bridge from your server

`createBridgeManagement({ issuer, appKey })` from the same entry provisions workspaces, invites people and sets flags from your server's own code (`mgmt.workspaces.create`, `mgmt.users.invite`, `mgmt.flags.toggle`, `mgmt.events.query`). It does only what the key's privileges allow. Keys are never made with a key.
