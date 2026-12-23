# Bridge Express 1.0 — Integration

You are adding The Bridge to an Express API with `@nebulr-group/bridge-express` 1.0. One middleware checks every request's credential against the app's revocation list, gates routes with flags, holds and counts plan limits, calls Bridge's management API with the app's key, and checks Bridge's webhooks. It accepts and refuses exactly what `@nebulr-group/bridge-nestjs` 1.0 does. This guide is the first-time setup; the topic guides (auth, feature-flags, billing, team) go deeper.

For the topics beyond setup: `bridge guide express auth`, `bridge guide express feature-flags`, `bridge guide express billing`, `bridge guide express team`. With the MCP server: `get_integration_guide` with the same topic and `framework=express`.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`requireQuota` on the backend, `<QuotaGate>` in the browser), and **permission on one specific record** stays in app code ("only the author edits their post").

In Express, a route is gated by a rule with `featureFlag` (`rules: [{ match: '/reports/**', featureFlag: 'reports' }]`), by `requireFlag('…')` in the route, or by `bridge.require(req, { featureFlag: '…' })` in the handler. Write every gate that way from the start.

## Which line you are on

1.0 is in alpha and works with the new Bridge only. Install from the `alpha` tag, never `latest`: the 0.x plugin talks to the old Bridge API and fails here.

| You need | 1.0 |
|---|---|
| Settings | `BRIDGE_ISSUER` (required), `BRIDGE_APP_KEY` (required: the server refuses to start without it), `BRIDGE_WEBHOOK_SECRETS` (only if the app receives webhooks) |
| Who is calling | `bridge.actorOf(req)`: `{ kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }` (`role` and `privileges` for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once) |
| A gate | a rule's `featureFlag`, `requireFlag('key')`, or `bridge.require(req, { featureFlag })` |
| A number | `requireQuota('metric')`, `syncQuota`, `bridge.quota()` |
| "Count this" | `meter('metric')`, `bridge.count()` |
| Bridge's API | `bridge.management` |
| Webhooks | `verifyWebhook({ body, headers, secrets })` |

There is no API base URL and no app id setting: everything else (key set, revocation list, API addresses) is read from the issuer. Express 4 or 5, Node 20.19 or later.

## 1. The app on Bridge

Over MCP: `create_app`, or `use_app` for an existing one. From a terminal (CLI 1.0, `npm i -g @nebulr-group/bridge-cli@alpha`): `bridge auth login`, then `bridge app create --name "<name>"` or `bridge app use <id>`.

Create it **without addresses**: `bridge app create --name "<name>"` and nothing more. An API has no addresses of its own in Bridge: browser origins, the email-links page and sign-in returns belong to the frontend that signs people in, and its guide sets them. Never guess one.

## 2. Install

```bash
npm i @nebulr-group/bridge-express@alpha
```

Use the project's package manager (`pnpm add`, `yarn add`, `bun add` with the same `@alpha` tag). The package brings `@nebulr-group/bridge-auth-core` with it and re-exports what an app needs from it; the app does not depend on it directly.

## 3. The settings

**The issuer.** Over MCP: `get_environment_info` gives `issuer`. From a terminal: `bridge app get` shows it. Write it into the project's `.env`:

```env
# .env (server only)
BRIDGE_ISSUER=https://<bridge>/identity-access/apps/<app id>
```

**The app key.** It never passes through you: you get a one-time code and run the command that comes with it, which writes the key into `.env` itself.

1. Get the code. Over MCP: `create_integration_key_code` (optional `name`, such as `"my-api dev server"`). From a terminal: `bridge key code --name "my-api dev server"`. Both need the developer to have signed in within the last 10 minutes; if Bridge answers that a recent sign-in is needed, ask them to sign in again (`bridge auth login`) and ask for the code again.
2. Run the command the answer gives (`npx @nebulr-group/bridge-cli@<version> key save --code …`), exactly as given, once, in the project's root folder, within 5 minutes. It writes `BRIDGE_APP_KEY` into `.env`, readable only by its owner, adds `.env` to `.gitignore` when git would not ignore it, refuses a file git tracks, and prints only `saved`.

Never read `.env`, print the key or paste it anywhere. A code works once: if the command fails, get a new code. The key holds what a working integration needs (the revocation list, usage and limits, flags) and nothing app-wide. A production key is the developer's: they make it in the Bridge dashboard and set it in their hosting.

**Express does not read `.env` by itself.** Start the development server with Node's own flag, in the project's `package.json` scripts:

```json
{
  "scripts": {
    "dev": "node --env-file=.env --watch src/server.js"
  }
}
```

With TypeScript run through `tsx`, pass the same `--env-file=.env` flag to `tsx` (it takes Node's flags). If the project already loads `.env` another way (`import 'dotenv/config'` at the top of the entry file), keep that. In production the hosting sets the variables; `.env` stays on the developer's machine.

## 4. The middleware

```ts
// src/server.ts
import express from 'express';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer } from '@nebulr-group/bridge-express';

// BRIDGE_ISSUER and BRIDGE_APP_KEY from the environment. Make it when the server starts.
const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
  ],
});

const app = express();
// app.use(cors({ origin: [...] })) goes here, before the bridge: a browser's preflight carries no credential.
app.use(bridge);                 // every route below needs a credential unless a rule opens it
app.use(express.json());

app.get('/health', (_req, res) => {
  const status = bridge.status();
  res.json({ ok: true, revocationList: status === null ? 'starting' : { ready: status.ready } });
});

app.get('/me', (req, res) => {
  res.json(bridge.actorOf(req));
});

app.use(bridgeErrorHandler());   // last: answers what bridge.require throws
const server = app.listen(Number(process.env.PORT ?? 3000));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    void bridge.close().then(() => process.exit(0));
  });
}
```

What each piece does:

- **`createBridgeServer()`** reads `BRIDGE_ISSUER` and `BRIDGE_APP_KEY` from the environment (or takes `{ issuer, appKey }`), and refuses to start without either: Bridge serves the revocation list to the app's own key only, so without it no token could be checked. Call it when the server starts, not in a module a build step imports.
- **`bridgeMiddleware(server, options)`** checks every request it sees. It runs before Express picks a route, so mount it where it should apply: `app.use(bridge)` for the whole app, `router.use(bridge)` for one router. Routes no rule names need a valid credential (`defaultAccess: 'protected'`); `public: true` in a rule opens a route. In an API that already has routes, ask the developer which are open to everyone: a route that was open before stays open (`public: true`) unless they say otherwise.
- **`bridgeErrorHandler()`**, after every route, answers a `BridgeRefusal` thrown by `bridge.require` with the right status and body.
- **`bridge.close()`** sends what is counted and stops following the revocation list when the server shuts down.
- **`express.json()` after the middleware**, globally or per route. A webhook receiver needs the raw body, so it is registered before a global `express.json()` (team guide).

**Rules.** `rules: [{ match, public, featureFlag, method }]`. `match` is a path with `*` for one segment and `**` for any number, matched against the request's path as Express's router reads it (case and a trailing slash ignored, the query left off). The first rule that matches decides. `method` limits a rule to one HTTP method. Adding a flag to a path that already has a rule is an edit of that rule, not a new one. `defaultAccess: 'public'` opens the routes no rule names; use it only when the developer asks.

Other options: `strictWrites` (default `true`: writes are checked against a revocation list at most 30 seconds behind), `manageRoute` (default `/subscription`: the upgrade page named in a `402`), `debug` (logs what is decided, never a credential).

## 5. The caller

```ts
app.get('/projects', async (req, res, next) => {
  try {
    const actor = bridge.actorOf(req)!;           // the middleware verified it: this route is protected
    res.json(await projects.findAll({ workspaceId: actor.workspaceId }));
  } catch (error) {
    next(error);
  }
});
```

The workspace a request acts in is `actor.workspaceId`. It comes from the verified token only: never take a workspace id from the body, a query or a header the client sent.

## 6. The frontend calls the API with the person's token

The middleware reads `Authorization: Bearer <access token>` (a person) or `x-api-key` (a key). A frontend on a Bridge 1.0 plugin calls the API with `bridgeFetch`, which adds the token and opens the upgrade dialog on a plan refusal; list the API's origin in the frontend's `tokenOrigins` when it runs on another origin. Allow the frontend's origin in the API's own CORS settings (the `cors` package, for example), with `app.use(cors(...))` **before** `app.use(bridge)`: a browser's preflight (`OPTIONS`) carries no credential and must be answered before the check. CORS is Express's setting, not Bridge's.

Sign-in itself happens in the frontend (`bridge guide svelte`, `bridge guide angular`, `bridge guide nextjs`, `bridge guide react`). The API never shows a sign-in page and never handles a password.

**In the same process as an Angular SSR server** (API routes in Angular's `server.ts`, after `bridgeSession`): make the server with `createBridgeServer({ revocationUpdates: 'polling' })`. Angular's server rendering replaces the global `Event`, so live revocation notices cannot open there; polling refuses an ended session within about 10 seconds.

## Where to go next

- **auth** (`bridge guide express auth`, MCP `get_integration_guide topic=auth framework=express`): rules, keys, `bridge.require`, `accept`.
- **feature-flags**: `requireFlag`, rule `featureFlag`, `bridge.flags`, flags for visitors.
- **billing**: plan limits, plan features, reading the workspace's plan, the refusals the frontend reads.
- **team**: the workspace, members and invites from the server, webhooks.
- Shared guides: `fit-together` (how roles, plans, limits and flags fit) before setting up any of them; `mechanisms` for how limits and upgrades work.

Checkout, the plan picker and the Stripe redirect live in the frontend plugin and in Bridge. Do not add payments code to the backend.
