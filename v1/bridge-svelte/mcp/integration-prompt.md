# Bridge SvelteKit Integration (bridge-svelte 1.0)

You are adding The Bridge to a SvelteKit application with `@nebulr-group/bridge-svelte` 1.0. The whole integration is one setting, the issuer, and three small files. Sign-in happens inside the app: the sign-in, sign-up and password pages render in the app's own layout, and the plugin serves every one of them itself.

For the topics beyond setup: `bridge guide svelte sdk-auth` (sign-in pages), `bridge guide svelte feature-flags`, `bridge guide svelte billing`, `bridge guide svelte team`, `bridge guide svelte branding` (the look). With the MCP server: `get_integration_guide` with the same topic and `framework=svelte`.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, `meter()` and Bridge's refusal on the server), and **permission on one specific record** stays in app code ("only the author edits their post").

In SvelteKit: a piece of UI is `<FeatureFlag key="…">`; a page is a route rule `{ match: '/admin/*', featureFlag: 'admin-area', redirectTo: '/' }`; a nav link is the same `<FeatureFlag>` around the link. The browser shows or hides; your server enforces with `@nebulr-group/bridge-svelte/server` (or the backend plugin) on every call.

## 0. SSR on or off

What decides the setup is whether SvelteKit builds the pages on the server (SSR), not whether the app has server files. Read the project, then say in one line which case you found:

1. **SSR off**: `export const ssr = false` in the root `src/routes/+layout.ts`, or `@sveltejs/adapter-static` in `svelte.config.js` (on SvelteKit 3, the `sveltekit()` plugin in `vite.config.ts`). Sign-in runs in the browser and the route rules go in `bridgeBootstrap({ rules })` (step 3). No session. If the app has `+server.ts` routes of its own, add `src/hooks.server.ts` with `bridgeHandle({ rules })` (no `session`) and the app key (*API routes in an app with SSR off*, below); otherwise no `bridgeHandle` at all. A separate backend checks the token `bridgeFetch` sends (`bridge guide nestjs`, or `bridge guide javascript server`).
2. **SSR on, with pages** (`+page.svelte` files, no `ssr = false`, a server adapter): run the server session, `bridgeHandle({ rules, session: true })`, with one rules file for both sides (*SSR on: the server session*, below).
3. **No pages, only `+server.ts` routes** (SvelteKit as an API for a separate front end): `bridgeHandle({ rules })` without `session`, plus the app key; no `bridgeBootstrap`.
4. **A new or empty app, or unclear signs**: ask the developer, "Will SvelteKit build your pages on the server (SSR on), or run as a front end only?" and follow the answer.

## 1. Install (1.0 is in alpha)

```bash
bun add @nebulr-group/bridge-svelte@alpha
```

Use the project's package manager (`pnpm add`, `yarn add`, `npm i` with the same `@alpha` tag). Never install from `latest`: the 0.x line talks to the old Bridge and fails against this one. Nothing else to install; the plugin brings `@nebulr-group/bridge-auth-core` with it.

## 2. The one setting: the issuer, and the app's addresses

From a terminal, in the project root, with CLI 1.0 (`npm i -g @nebulr-group/bridge-cli@alpha`, then `bridge auth login` and choosing the app (`bridge app list`, then `bridge app use <id>` for one the developer has, or `bridge app create --name "<name>"` for a new one, which it chooses)):

```bash
bridge app setup --url http://localhost:5173
```

It writes `PUBLIC_BRIDGE_ISSUER=<the app's issuer>` into `.env`, and adds `http://localhost:5173` as the app's **browser-origin** address and `http://localhost:5173/auth` as its **email-links** address, so the pages may call Bridge and the links in Bridge's emails (finishing sign-up, resetting a password, invites) land on the app's own sign-in pages. Use the real dev port. Production addresses later:

```bash
bridge app address add https://app.example.com --use browser-origin
bridge app address add https://app.example.com/auth --use email-links
```

With the MCP server instead: `get_environment_info` gives the `issuer`; `update_app` with `allowedOrigins` (it replaces the whole list: pass the existing origins from `get_app` plus the new one) and `uiUrl` (the email-links address, `https://<app>/auth`).

**Then the app's default sign-in return, always.** Finishing a sign-up, an invite or a passkey link signs the person in through the app's default sign-in return; an app without one refuses the last step of every sign-up with `redirect_uri is required: the app has no default sign-in return`. The plugin serves it at `/auth/callback`:

```bash
bridge app address add http://localhost:5173/auth/callback --use sign-in-return
bridge app default-return http://localhost:5173/auth/callback
```

With the MCP server: `update_app` with `defaultCallbackUri` (`http://localhost:5173/auth/callback`), which also registers it as a sign-in return. In production, add and choose the production address the same way.

```env
# .env
PUBLIC_BRIDGE_ISSUER=https://…/identity-access/apps/<app id>
```

There is no app id setting and no API base URL: the plugin reads every endpoint from the issuer. The issuer must be `https`, except `http://localhost` on the developer's machine.

**SvelteKit 3** reads an environment variable only when the app declares it:

```ts
// src/env.ts (SvelteKit 3 only)
import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
  PUBLIC_BRIDGE_ISSUER: { public: true },
});
```

SvelteKit 2 reads `.env` as it is; only SvelteKit 3 needs the declaration. Either way you may pass `issuer` to `bridgeBootstrap()` yourself instead.

On SvelteKit 3 the app's own setup differs, not Bridge's files: its settings (adapter, preprocess) go in the `sveltekit()` plugin in `vite.config.ts` (there is no `svelte.config.js`), TypeScript extends `$app/tsconfig`, and `src/lib` is imported as `#lib`. The quickstart's "SvelteKit 2 or 3" shows both.

## 3. The three files

**`src/routes/+layout.ts`**:

```ts
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';

export const ssr = false;

export const load = bridgeBootstrap({
  rules: [{ match: '/', public: true }],
});
```

**`src/routes/+layout.svelte`**:

```svelte
<script lang="ts">
  import '@nebulr-group/bridge-svelte/styles';
  import { BridgeBootstrap } from '@nebulr-group/bridge-svelte';

  let { children } = $props();
</script>

<BridgeBootstrap>
  {@render children()}
</BridgeBootstrap>
```

**`src/routes/auth/[...bridge]/+page.svelte`**:

```svelte
<script lang="ts">
  import { BridgeAuthRoutes } from '@nebulr-group/bridge-svelte';
</script>

<BridgeAuthRoutes />
```

That is the integration. What each piece does:

- **`ssr = false`** keeps Bridge in the browser (step 0, case 1). With SSR on, the server signs people in instead (*SSR on: the server session*, below).
- **Everything is protected by default** (`defaultAccess: 'protected'`). The sign-in pages under `auth.base` (`/auth`) are always reachable; open other pages with `public: true` rules. In an app that already has pages, ask the developer which of them need sign-in: a page that was open before stays open (`public: true`) unless they say otherwise. A signed-out visitor on a protected page goes to `/auth/sign-in?redirectUri=…` and comes back to that page afterwards.
- **`<BridgeBootstrap>`** renders the app once Bridge is ready, starts flags and Live updates, follows the email links, and renders the "Confirm it is you" and upgrade dialogs. Write no ready-state logic of your own; put navigation and the shell inside it.
- **The styles import** gives Bridge's components their structure and default look. Keep it, also with Tailwind or a component library, and make it match the app with `--bridge-*` tokens (step 5).
- **The `[...bridge]` file** serves every sign-in page: `/auth/sign-in`, `/auth/sign-up`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/set-password`, `/auth/invite`, `/auth/workspaces`, `/auth/magic-link`, `/auth/passkey-setup`, and `/auth/profile` (the signed-in person's profile and Security settings: passkeys, password, two-step; link to it from your account menu). Any other address under `/auth` gets the app's own 404.

**Route rules.** `match` is an exact path, a path with `*` (`'/docs/*'`) or a `RegExp`; the first match wins. `public: true` opens a page to visitors. `featureFlag: 'key'` (or `{ any: [...] }` / `{ all: [...] }`) with `redirectTo` closes a page while the flag is off. Adding a flag to a path that already has a rule is an edit of that rule, not a new one. With a `hooks.server.ts` (below), the same list moves to `src/lib/bridge.rules.ts`, which `+layout.ts` and `hooks.server.ts` both import.

### SSR on: the server session

Step 0, case 2. Leave out `export const ssr = false;`: the server signs people in itself. The session lives in two cookies the page cannot read, so load functions, form actions and the first page after sign-in know who is signed in, and a signed-out visitor never gets a protected page's HTML. It needs three settings and three files besides the two above:

1. **The app key and the session secret, `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET`.** Get a one-time code with `bridge key code` (MCP: `create_integration_key_code`) and run the command it returns in the project's root folder: it writes the key into `.env` (readable only by its owner, kept out of git) and prints only "saved". Never read or print it. A developer at their own terminal runs `bridge key create --name "Server"` instead, which writes the key and, when SvelteKit builds the pages on the server, a new `BRIDGE_SESSION_SECRET` when `.env` has none (`--session` asks for it in any project).
2. **If `.env` still has no `BRIDGE_SESSION_SECRET`** (the one-time code writes only the key): the app's own, at least 32 characters, separate from the app key. Make it and write it into `.env` in one step, without showing it:

   ```bash
   node -e "require('fs').appendFileSync('.env','BRIDGE_SESSION_SECRET='+require('crypto').randomBytes(32).toString('base64url')+'\n',{mode:0o600})"
   ```

   Run it once; never replace an existing one (it would sign everyone out). Production gets its own secret in the hosting's settings. Without it `bridgeHandle` refuses to start (never while SvelteKit builds).
3. **The session's sign-in return.** Register `<origin>/auth/session/callback`: `bridge app address add http://localhost:5173/auth/session/callback --use sign-in-return` (MCP: `add_redirect_uri`). Production adds its own the same way.

`.env` then holds `PUBLIC_BRIDGE_ISSUER`, `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET`. One rules file for the browser and the server (on SvelteKit 3, which has no `$lib`, import it as `#lib/bridge.rules.js`):

```ts
// src/lib/bridge.rules.ts: the rules that were inline in +layout.ts, unchanged
export const rules = [
  { match: '/', public: true },
  { match: '/api/health', public: true }, // an API route anyone may call, or one with a secret of its own (a webhook)
];
```

```ts
// src/routes/+layout.ts: no `ssr` line
import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { rules } from '$lib/bridge.rules';

export const load = bridgeBootstrap({ rules });
```

```ts
// src/hooks.server.ts: the issuer, the app key and the session secret come from .env by themselves
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';

export const handle = bridgeHandle({ rules, session: true });
```

```ts
// src/routes/+layout.server.ts: who is signed in (never a token), for bridgeBootstrap
export const load = ({ locals }) => ({ session: locals.bridge.session });
```

On SvelteKit 3, declare `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET` in `src/env.ts` next to the issuer, each as `{ schema: (value) => value }` (read when the app starts, so a build needs no secret). No `app.d.ts` step: the package types `event.locals.bridge`. `session: { secret: [newSecret, oldSecret] }` passes the secrets yourself, to rotate them. The rules file may also `export const defaultAccess = 'public'` (protect only the routes you mark `public: false`); pass it to both: `bridgeBootstrap({ rules, defaultAccess })` and `bridgeHandle({ rules, defaultAccess, session: true })`.

Every page, server load, form action and API route (`+server.ts`) is then protected unless a rule makes it public, before the app's code runs. What a refused request gets:

| | API route or form action | Page or server `load` |
|---|---|---|
| No token | `401` | Sent to sign-in |
| Session ended | `401` | Sent to sign-in, with "Your session ended" |
| Flag off | `403` (`402` when the flag needs a plan the workspace isn't on; `bridgeFetch` offers the upgrade) | Sent to `redirectTo`, else `403` |
| Bridge can't be reached | `503`, try again in 5 seconds | `503` |

API routes and form actions get `application/problem+json`. Load functions read `event.locals.bridge.session`; `require(event)` and `flagsFor(event)` work as before. A route with credentials of its own that Bridge should not look at at all goes in `skip`.

### API routes in an app with SSR off

Step 0, cases 1 (with `+server.ts` routes) and 3. No session and no session secret: the pages call the routes with `bridgeFetch`, which sends the person's token, and the server checks it under the same rules. Write the app key with `bridge key code` (or `bridge key create --name "Server"`, which writes no session secret here), move the rules to `src/lib/bridge.rules.ts` as above, and add:

```ts
// src/hooks.server.ts: the issuer and BRIDGE_APP_KEY come from .env by themselves
import { bridgeHandle } from '@nebulr-group/bridge-svelte/server';
import { rules } from '$lib/bridge.rules';

export const handle = bridgeHandle({ rules });
```

Every `+server.ts` route is then protected unless a rule makes it public: `401` without a token, `403` (or `402`) when a rule's flag is off, `503` while Bridge can't be reached, as `application/problem+json`. Nothing else is needed for server loads or form actions; keep the data behind `+server.ts` routes.

## 4. Signed in, signing out, calling your API

```svelte
<script lang="ts">
  import { signedIn, user, workspace, ProfileName, SignOutButton } from '@nebulr-group/bridge-svelte';
</script>

{#if $signedIn}
  <a href="/auth/workspaces">{$workspace?.name}</a>
  <ProfileName />
  <SignOutButton />
{:else}
  <a href="/auth/sign-in">Sign in</a>
{/if}
```

| You need | Use |
|---|---|
| Signed in? | `$signedIn` |
| The person | `$user` (`{ id, email, emailVerified }` or `null`), `$me` for the profile (`{ value, loading, error }`) |
| The workspace | `$workspace` (`{ id, name, logo, role, standing }` or `null`), `$workspaces` for the list |
| The whole session | `$session` (`loading`, `signed-out` with a reason, `signed-in`); `$session.workspace` is `{ id, standing, role, privileges }`: the person's role and privileges from the access token, for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once |
| Whether someone gets a feature | a flag: `<FeatureFlag key>`, `useFlag(key)`, or a route rule with `featureFlag` (`bridge guide svelte feature-flags`) |
| How much of a limit is left | `useQuota(metric)`, `<QuotaGate metric>` (`bridge guide svelte billing`) |
| The Bridge client, for your own screens | `getBridge()` |

`$workspace.role` is there to show, never to gate: gate on a flag.

Call the app's own API with `bridgeFetch`: it is `fetch` with the person's token and one refresh after a `401`, and it opens the upgrade dialog when the API refuses at a plan limit with a `402`. It sends the token only to the page's own origin, Bridge, and `tokenOrigins` you list (`bridgeBootstrap({ tokenOrigins: ['https://api.example.com'] })`). Do not write a `fetchWithAuth` helper.

```ts
import { bridgeFetch } from '@nebulr-group/bridge-svelte';

const res = await bridgeFetch('/api/projects', { method: 'POST', body: JSON.stringify(input) });
```

The server side of that call checks the token: `bridgeHandle` with the route rules in `src/hooks.server.ts` when the SvelteKit app has its own API routes (above); otherwise the separate backend, such as NestJS with `@nebulr-group/bridge-nestjs@alpha` (`bridge guide nestjs`).

## 5. The look

The added pages must look like the rest of the app, not like Bridge's defaults. Read `bridge guide svelte branding` and do what it says: read the app's own styling and set the matching `--bridge-*` tokens in the app's stylesheet. Skip it only when the developer asks for Bridge's default look, or the app has no styling of its own (then say so in one line).

## Everything else the package exports

Reach for these before writing an equivalent; each is imported from `@nebulr-group/bridge-svelte`.

| Component | Does | Guide |
|---|---|---|
| `BridgeAuthRoutes`, `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`, `PasskeyManager`, `SocialButtons`, `SecondStepForm`, `SignOutButton`, `ProfileName` | Sign-in pages and their parts | `bridge guide svelte sdk-auth` |
| `BridgeBillingRoutes`, `PlanPicker`, `CurrentPlan`, `BillingPortalButton`, `SubscriptionStatus`, `BillingNotice`, `CheckoutNotice`, `QuotaBanner`, `QuotaGate`, `UpgradeDialog` | Plans, checkout, the portal, notices and plan limits | `bridge guide svelte billing` |
| `TeamPanel`, `MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm`, `ProfileForm` | Members, invites, roles, the workspace and the profile | `bridge guide svelte team` |
| `FeatureFlag` | Markup behind a flag | `bridge guide svelte feature-flags` |
| `LiveStatusBadge` | Whether Live updates are connected, for development builds | — |

## In short

- `@nebulr-group/bridge-svelte@alpha` installed; old auth packages and their settings removed
- The app has a default sign-in return (`<origin>/auth/callback`), or sign-up cannot finish
- `.env` has `PUBLIC_BRIDGE_ISSUER` (and `src/env.ts` declares it on SvelteKit 3)
- The dev origin is a `browser-origin` address and `<origin>/auth` the `email-links` address
- SSR is decided (step 0). SSR off: `src/routes/+layout.ts` has `ssr = false` and `export const load = bridgeBootstrap({ rules })`; `bridgeHandle({ rules })` without session only when there are `+server.ts` routes. SSR on: no `ssr` line, `src/lib/bridge.rules.ts` shared by `+layout.ts` and `hooks.server.ts` (`bridgeHandle({ rules, session: true })`), `+layout.server.ts`, and `.env` has `BRIDGE_APP_KEY` and `BRIDGE_SESSION_SECRET` too
- `src/routes/+layout.svelte`: styles imported, the app inside `<BridgeBootstrap>`, no ready flag of your own
- `src/routes/auth/[...bridge]/+page.svelte` renders `<BridgeAuthRoutes />`
- The look follows the app (`bridge guide svelte branding`)
- Calls to the app's own API go through `bridgeFetch`
