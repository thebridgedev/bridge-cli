# Bridge NestJS 1.0 — Integration

You are adding The Bridge to a NestJS API with `@nebulr-group/bridge-nestjs` 1.0. The plugin checks every request's credential, gates endpoints with flags, holds and counts plan limits, calls Bridge's management API with the app's key, and checks Bridge's webhooks. This guide is the first-time setup; the topic guides (auth, feature-flags, billing, team) go deeper.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains "users:write"`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, `@RequireQuota` on the backend), and **permission on one specific record** stays in app code ("only the author edits their post").

In NestJS, an endpoint is `@RequireFlag('…')` on the handler (or a route rule with `featureFlag`).

## Which line you are on

1.0 is in alpha and works with the new Bridge only. Install from the `alpha` tag, never `latest`: the 0.x plugin talks to the old Bridge API and fails here.

| You need | 1.0 |
|---|---|
| Settings | `BRIDGE_ISSUER` (required), `BRIDGE_APP_KEY` (required, server only: the module checks every token against the revocation list, which only the app key can read; it also counts usage and holds plan limits), `BRIDGE_WEBHOOK_SECRETS` (only if the app receives webhooks) |
| Who is calling | `@CurrentActor()`: `{ kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }` (`role` and `privileges` for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once) |
| A gate | `@RequireFlag('key')`, or a route rule with `featureFlag` |
| A number | `@RequireQuota('metric')`, `@SyncQuota`, `BridgeQuotaService` |
| "Count this" | `@Meter('metric')`, `BridgeService.count()` |
| Bridge's API | `BridgeManagementService` |
| Webhooks | `@BridgeWebhook()` with `@WebhookEvent()` |

There is no API base URL and no app id setting: everything else (key set, revocation list, API addresses) is read from the issuer.

## Prerequisites

1. An app on Bridge. Over MCP: `create_app`, or `use_app` for an existing one. From a terminal (CLI 1.0, `npm i -g @nebulr-group/bridge-cli@alpha`): `bridge auth login`, then `bridge app create --name "<name>"` or `bridge app use <id>`. Create it **without addresses**: `--name` and nothing more. A NestJS API has no addresses of its own in Bridge (no browser origin, email-links page or sign-in return); those belong to a frontend that signs people in, and that frontend's guide sets them. Never guess one.
2. The app's issuer. Over MCP: `get_environment_info` (`issuer`). From a terminal: `bridge app get` (`trust.issuer`), then write it into `.env` as `BRIDGE_ISSUER`. Use `bridge app setup --var BRIDGE_ISSUER --dotenv .env --url <frontend origin>` only when the project has a real frontend at that address: it also registers that origin and its `/auth` page.
3. NestJS 10, 11 or 12, Node 20.19 or later.

## Install

```bash
npm i @nebulr-group/bridge-nestjs@alpha
```

The plugin brings `@nebulr-group/bridge-auth-core` with it; the app does not depend on it directly.

## Settings

```bash
# .env (server only; never in a browser bundle)
BRIDGE_ISSUER=https://<bridge>/identity-access/apps/<app id>
# BRIDGE_APP_KEY is written by the one-time-code command below; never write, read or print it yourself
# BRIDGE_WEBHOOK_SECRETS: the developer's own; they copy the signing secret from the dashboard's Webhooks page into it ("new,old" during a rotation). No CLI command or MCP tool reads it, and it never goes through you
```

`BRIDGE_APP_KEY` is an app key. Get a one-time code with `bridge key code` (MCP: `create_integration_key_code`) and run the command it returns in the project's root folder: it writes `BRIDGE_APP_KEY` into `.env` (readable only by its owner, kept out of git) and prints only "saved". The key holds what the integration needs, `billing.usage:write` for counting usage and holding plan limits included. Every NestJS app needs it: without it the module refuses to start, because it could not check whether a token was revoked.

## Register the module

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { BridgeModule } from '@nebulr-group/bridge-nestjs';

@Module({
  imports: [BridgeModule.forRoot({ guard: { global: true } })],
})
export class AppModule {}
```

`forRoot()` reads `BRIDGE_ISSUER`, `BRIDGE_APP_KEY` and `BRIDGE_WEBHOOK_SECRETS` from the environment when they are not passed. Nest does not load `.env` by itself. Load it at the top of `app.module.ts`, before the `@Module` decorator, so the values are there when `forRoot()` reads them:

```ts
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env'); // Node 20.12+; in production the host sets the variables
```

If the app already uses `@nestjs/config`, use `forRootAsync` with it instead. With a config service, `BridgeModule.forRootAsync({ imports, inject, useFactory })` returns the same settings.

With `guard: { global: true }` every route needs a valid credential unless it says `@Public()` or a rule opens it. Without it, put `@UseGuards(BridgeAuthGuard)` on each controller that needs one.

If the app receives webhooks, create it with the raw body, so signatures are checked over the bytes as they arrived:

```ts
// main.ts
const app = await NestFactory.create(AppModule, { rawBody: true });
```

## Public routes and the caller

```ts
import { Controller, Get } from '@nestjs/common';
import { BridgeService, CurrentActor, Public, type Actor } from '@nebulr-group/bridge-nestjs';

@Controller()
export class AppController {
  constructor(private readonly bridge: BridgeService) {}

  @Public()
  @Get('health')
  health() {
    const status = this.bridge.status();
    return { ok: true, revocationList: status === null ? 'starting' : { ready: status.ready } };
  }

  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return actor;
  }
}
```

The workspace a request acts in is `actor.workspaceId` (`@CurrentActor('workspaceId')`). It comes from the verified token only: never take a workspace id from the body, a query or a header the client sent.

## The frontend calls the API with the person's token

The guard reads `Authorization: Bearer <access token>` (a person) or `x-api-key` (a key). A SvelteKit frontend on `@nebulr-group/bridge-svelte` 1.0 calls the API with `bridgeFetch`, which adds the token and opens the upgrade dialog on a plan refusal; list the API's origin in the frontend's `tokenOrigins` when it runs on another origin. Allow the frontend's origin in Nest's own CORS settings (`app.enableCors({ origin: [...] })`).

## Where to go next

- **auth** (`get_integration_guide topic=auth framework=nestjs`, `bridge guide nestjs auth`): the guard, keys, `@AcceptAuth`, `@Strict`.
- **feature-flags**: `@RequireFlag`, `@Flag`, rules, flags for visitors.
- **billing**: plan limits, plan features, reading the workspace's plan, the refusals your frontend reads.
- **team**: the workspace, members and invites from the server, webhooks for team changes.
- Shared guides: `fit-together` (how roles, plans, limits and flags fit) before setting up any of them; `mechanisms` for how limits and upgrades work.

Checkout, the plan picker and the Stripe redirect live in the frontend plugin and in Bridge. Do not add payments code to the backend.
