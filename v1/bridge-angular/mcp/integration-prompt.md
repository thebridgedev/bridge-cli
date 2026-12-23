# Bridge Angular Integration (bridge-angular 1.0)

You are adding The Bridge to an Angular app with `@nebulr-group/bridge-angular` 1.0. The whole integration is one setting, the issuer, and edits to three files. Sign-in happens inside the app: the sign-in, sign-up and password pages render in the app's own layout, and the package serves every one of them from one route. An app that renders pages on the server (Angular SSR, `ng new --ssr`) adds the server sign-in session in `server.ts` (step 5).

For the topics beyond setup: `bridge guide angular sdk-auth` (sign-in pages), `bridge guide angular feature-flags`, `bridge guide angular billing`, `bridge guide angular team`, `bridge guide angular branding` (the look). With the MCP server: `get_integration_guide` with the same topic and `framework=angular` (`auth` for sign-in).

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<bridge-quota-gate>` in the browser, the backend's limit on the server), and **permission on one specific record** stays in app code ("only the author edits their post").

In Angular: a piece of UI is `<bridge-feature-flag key="…">`; a page is a route rule `{ match: '/admin/*', featureFlag: 'admin-area', redirectTo: '/' }` in `provideBridge`; a nav link is the same `<bridge-feature-flag>` around the link. The browser shows or hides; the app's API enforces the same flag on every call with a backend package (`bridge guide express`, `bridge guide nestjs`). Write every gate that way from the start.

## 1. Install (1.0 is in alpha)

```bash
npm install @nebulr-group/bridge-angular@alpha
```

Use the project's package manager (`pnpm add`, `yarn add`, `bun add` with the same `@alpha` tag). Never install from `latest`: the 0.x line talks to the old Bridge and fails against this one. Nothing else to install; the package brings `@nebulr-group/bridge-auth-core` with it. Angular 21 or 22.

## 2. The issuer, and the app's addresses

Over MCP: `list_apps` and `use_app`, or `create_app`, then `get_environment_info` gives the `issuer`. From a terminal, with CLI 1.0 (`npm i -g @nebulr-group/bridge-cli@alpha`, then `bridge auth login` and choosing the app (`bridge app list`, then `bridge app use <id>` for one the developer has, or `bridge app create --name "<name>"` for a new one, which it chooses)): `bridge app get` shows it.

Then the app's addresses. Use the real dev port (`ng serve` uses `4200`):

```bash
bridge app address add http://localhost:4200 --use browser-origin
bridge app address add http://localhost:4200/auth --use email-links
bridge app address add http://localhost:4200/auth/callback --use sign-in-return
bridge app default-return http://localhost:4200/auth/callback
```

With the MCP server: `update_app` with `allowedOrigins` (it replaces the whole list: pass the existing origins from `get_app` plus the new one), `uiUrl` (`http://localhost:4200/auth`, the email-links address) and `defaultCallbackUri` (`http://localhost:4200/auth/callback`, which also registers it as a sign-in return).

- The **browser origin** lets the pages call Bridge.
- The **email-links** address is where links in Bridge's emails (finishing sign-up, resetting a password, invites, passkey setup) land: on the app's own sign-in pages.
- The **default sign-in return** is always needed: finishing a sign-up, an invite or a passkey link signs the person in through it, and an app without one refuses the last step of every sign-up (`redirect_uri is required: the app has no default sign-in return`). The package serves it at `/auth/callback`.

In production, add the production addresses the same way (`https://app.example.com`, `https://app.example.com/auth`, `https://app.example.com/auth/callback` as the default return).

## 3. The issuer in the app

The browser reads the issuer from the app's environment file. Create it when the app has none (`ng new` makes none):

```ts
// src/environments/environment.ts
export const environment = {
  bridgeIssuer: 'https://…/identity-access/apps/<app id>',
};
```

There is no app id setting and no API base URL: the package reads every endpoint from the issuer. The issuer must be `https`, except `http://localhost` on the developer's machine. The issuer is not a secret; the app key is, and it never goes in an environment file of the Angular app (that file ends up in the browser).

## 4. The three files

**`src/app/app.config.ts`**: add `provideBridge` next to the router (keep the providers the app has, such as `provideClientHydration`):

```ts
import type { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideBridge } from '@nebulr-group/bridge-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideBridge({
      issuer: environment.bridgeIssuer,
      rules: [{ match: '/', public: true }],
    }),
  ],
};
```

**`src/app/app.routes.ts`**: the sign-in pages as one route:

```ts
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'auth', children: BridgeAuthRoutes },
  // the app's own pages
];
```

**The root component** (`src/app/app.ts`, and its template `src/app/app.html` in an app made by `ng new`): import `BridgeBootstrap` and put the app inside `<bridge-bootstrap>`:

```ts
import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BridgeBootstrap } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, BridgeBootstrap],
  template: `<bridge-bootstrap><router-outlet /></bridge-bootstrap>`,
})
export class App {}
```

With a separate template, the same markup goes in `app.html`: wrap `<router-outlet />` (and the app's navigation and shell) in `<bridge-bootstrap>`.

That is the integration in the browser. What each piece does:

- **`provideBridge`** makes the client, runs the route rules on every navigation (no `canActivate` to add), follows the email links, and adds Bridge's stylesheet before the first render (in `@layer bridge`, so the app's CSS wins). There is no stylesheet to list in `angular.json`.
- **Everything is protected by default** (`defaultAccess: 'protected'`). The sign-in pages under `auth.base` (`/auth`) are always reachable; open other pages with `public: true` rules. In an app that already has pages, ask the developer which of them need sign-in: a page that was open before stays open (`public: true`) unless they say otherwise. A signed-out visitor on a protected page goes to `/auth/sign-in?redirectUri=…` and comes back to that page afterwards.
- **`<bridge-bootstrap>`** renders the upgrade dialog, the "Confirm it is you" dialog, the notices and the workspace deletion notice. Write no ready-state logic of your own.
- **`BridgeAuthRoutes`** serves every sign-in page: `/auth/sign-in`, `/auth/sign-up`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/set-password`, `/auth/invite`, `/auth/workspaces`, `/auth/magic-link`, `/auth/passkey-setup`, `/auth/callback`, and the signed-in person's `/auth/profile`, `/auth/security` and `/auth/team`. The pages load on first visit, in a chunk of their own. Any other address under `/auth` falls through to the app's own `**` route.

**Route rules.** `match` is an exact path, a path with `*` (`'/docs/*'`) or a `RegExp`; the first match wins. `public: true` opens a page to visitors (and skips the sign-in startup work there, so public pages show at once). `featureFlag: 'key'` (or `{ any: [...] }` / `{ all: [...] }`) with `redirectTo` closes a page while the flag is off. Adding a flag to a path that already has a rule is an edit of that rule, not a new one.

## 5. Pages rendered on the server (Angular SSR)

Skip this step for an app without server rendering (no `src/server.ts`). An app made with `ng new --ssr` renders pages on the server, and there the server signs people in itself: the session lives in two cookies the page cannot read, so a page rendered on the server, and the very first page after sign-in, know who is signed in, and a signed-out visitor never gets a protected page's HTML. It needs three server settings and four edits.

**The server's settings**, in `.env` in the project root (server only; never in `environment.ts`):

1. `BRIDGE_ISSUER`: the same issuer as in step 2. Add the line `BRIDGE_ISSUER=<the issuer>` to `.env`.
2. `BRIDGE_APP_KEY`: the app key. It never passes through you: get a one-time code, over MCP `create_integration_key_code` (optional `name`, such as `"my-app dev server"`), or from a terminal `bridge key code --name "my-app dev server"`. Both need the developer to have signed in within the last 10 minutes; if Bridge answers that a recent sign-in is needed, ask them to sign in again and ask for the code again. Then run the command the answer gives (`npx @nebulr-group/bridge-cli@<version> key save --code …`), exactly as given, once, in the project's root folder, within 5 minutes. It writes `BRIDGE_APP_KEY` into `.env`, readable only by its owner, adds `.env` to `.gitignore` when git would not ignore it, and prints only `saved`. Never read `.env`, print the key or paste it anywhere; if the command fails, get a new code.
3. `BRIDGE_SESSION_SECRET`: the app's own secret that seals the session cookies, at least 32 characters, separate from the app key. Make it and write it in one step, so it is never shown:

   ```bash
   node -e "require('fs').appendFileSync('.env','BRIDGE_SESSION_SECRET='+require('crypto').randomBytes(32).toString('base64url')+'\n',{mode:0o600})"
   ```

   Run it once. Never echo or print the secret.

**Render the pages on the server, not prerendered.** `ng new --ssr` prerenders every page (`RenderMode.Prerender` for `'**'`), and its build fails on Bridge's pages ("The route 'auth/**' is set for prerendering but has a defined matcher"); a prerendered page also knows nobody. Replace the rule:

```ts
// src/app/app.routes.server.ts
import { RenderMode, type ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [{ path: '**', renderMode: RenderMode.Server }];
```

To keep prerendering some of the app's own public pages, list them with `RenderMode.Prerender` before `'**'`.

**`src/server.ts`**: four edits to the file `ng new --ssr` made. Import `bridgeSession` and `existsSync`, load `.env`, add `bridgeSession()` after `express.static` and before Angular's handler, and hand who is signed in to the render. The rest of the file stays as the starter made it:

```ts
import { AngularNodeAppEngine, createNodeRequestHandler, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import { bridgeSession } from '@nebulr-group/bridge-angular/server';   // 1. add
import express from 'express';
import { existsSync } from 'node:fs';                                 // 1. add
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');

// 2. add: the server's settings while developing. In production the hosting sets them and there is no .env.
if (existsSync('.env')) process.loadEnvFile('.env');

const app = express();
const angularApp = new AngularNodeAppEngine();

app.use(express.static(browserDistFolder, { maxAge: '1y', index: false, redirect: false }));

// 3. add: BRIDGE_ISSUER, BRIDGE_APP_KEY and BRIDGE_SESSION_SECRET from the server's environment.
app.use(bridgeSession());

app.use((req, res, next) => {
  angularApp
    .handle(req, { bridge: res.locals['bridge'] }) // 4. change: who is signed in, for the render
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

// … the starter's app.listen and `export const reqHandler = createNodeRequestHandler(app)`, unchanged
```

The dev server (`ng serve`) runs this file too, through `reqHandler`, so the session works while developing.

Write `res.locals['bridge']` with brackets: the starter's strict TypeScript (`noPropertyAccessFromIndexSignature`) refuses `res.locals.bridge`.

**The session's sign-in return.** Register it with the other addresses, for dev and production:

```bash
bridge app address add http://localhost:4200/auth/session/callback --use sign-in-return
```

With the MCP server: `add_redirect_uri` with `http://localhost:4200/auth/session/callback`.

**The app's hosts.** Angular's server refuses to render for a host it does not know and falls back to rendering in the browser. List the hosts the app is served on (host names, no port) in `angular.json`, under the build target's `options`:

```json
"security": { "allowedHosts": ["localhost", "app.example.com"] }
```

`provideBridge` needs nothing more: on the server its route rules decide the page (a signed-out visitor to a protected page gets a `302` to `/auth/sign-in` before any HTML), and `HttpClient` calls the render makes to the app's own origin carry the person's token. In the browser the page takes short access tokens from the server's `/auth/session` routes and keeps nothing in `localStorage`. `bridgeSession` refuses to start without the issuer, the app key or the secret, and stays quiet while `ng build` loads `server.ts`.

An SSR app's first bundle is close to Angular's default 500 kB budget. If `ng build` warns that the `initial` budget is exceeded by a little, raise that budget's `maximumWarning` in `angular.json` (the production configuration's `budgets`, to `600kB`, say); it is a warning, not an error.

## 6. Signed in, signing out, calling your API

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProfileMenu } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-header',
  imports: [RouterLink, ProfileMenu],
  template: `
    <header>
      <a routerLink="/">Acme</a>
      <bridge-profile-menu />
    </header>
  `,
})
export class Header {}
```

`<bridge-profile-menu>` shows Sign in and Sign up to a visitor, and to a signed-in person their name, Profile, Security, Team and Subscription (each behind its standard flag), the workspace switch and Sign out. To place the pieces yourself: `<bridge-profile-name />`, `<bridge-sign-out-button />` and a link to `/auth/workspaces` (`bridge guide angular sdk-auth`).

| You need | Use (each an Angular signal: call it) |
|---|---|
| Signed in? | `signedIn()` |
| The person | `user()` (`{ id, email, emailVerified }` or `null`), `me()` for the profile (`{ value, loading, error }`) |
| The workspace | `workspace()` (`{ id, name, logo, role, standing }` or `null`), `workspaces()` for the list |
| The whole session | `session()` (`loading`, `signed-out` with a reason, `signed-in`); its `workspace` is `{ id, standing, role, privileges }`: the person's role and privileges from the access token, for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once |
| Whether someone gets a feature | a flag: `<bridge-feature-flag key>`, `useFlag(key)`, `flag(key)`, or a route rule with `featureFlag` (`bridge guide angular feature-flags`) |
| How much of a limit is left | `useQuota(metric)`, `<bridge-quota-gate metric>` (`bridge guide angular billing`) |
| The Bridge client, for your own screens | `getBridge()` |

`workspace().role` is there to show, never to gate: gate on a flag.

Call the app's own API with `bridgeFetch`: it is `fetch` with the person's token and one refresh after a `401`, and it opens the upgrade dialog when the API refuses at a plan limit with a `402`. It sends the token only to the page's own origin, Bridge, and the `tokenOrigins` you list (`provideBridge({ tokenOrigins: ['https://api.example.com'] })`). Angular's `HttpClient` does not go through it in the browser: call your API with `bridgeFetch` where you want the token and the upgrade dialog. Do not write an interceptor or a `fetchWithAuth` helper of your own.

```ts
import { bridgeFetch } from '@nebulr-group/bridge-angular';

const res = await bridgeFetch('/api/projects', { method: 'POST', body: JSON.stringify(input) });
```

The server side of that call checks the token with a backend package: an Express API (or API routes in the SSR `server.ts`) with `@nebulr-group/bridge-express@alpha` (`bridge guide express`), a NestJS API with `@nebulr-group/bridge-nestjs@alpha` (`bridge guide nestjs`). In the SSR `server.ts`, `bridgeSession` puts the session's token on each request as an ordinary bearer, so API routes after it check it like any other; their Bridge server there is made with `revocationUpdates: 'polling'` (`bridge guide express`).

## 7. The look

The added pages must look like the rest of the app, not like Bridge's defaults. Read `bridge guide angular branding` and do what it says: read the app's own styling and set the matching `--bridge-*` tokens in `src/styles.css`. Skip it only when the developer asks for Bridge's default look, or the app has no styling of its own (then say so in one line).

## Everything else the package exports

Reach for these before writing an equivalent. The main entry `@nebulr-group/bridge-angular` has the setup and what an app shows on every page; the pages and their parts come from `/auth`, `/profile`, `/billing` and `/team`, so a new app's first bundle stays small. Each component is standalone: the class has the name below, the element is `bridge-<name>` (`SignInForm` is `<bridge-sign-in-form>`).

| Entry | Components | Guide |
|---|---|---|
| `@nebulr-group/bridge-angular` | `BridgeBootstrap`, `BridgeAuthRoutes`, `BridgeBillingRoutes`, `ProfileMenu`, `ProfileName`, `SignOutButton`, `FeatureFlag`, `QuotaGate`, `QuotaBanner`, `BillingNotice`, `Entitled`, `LiveStatusBadge` | this guide, feature-flags, billing |
| `@nebulr-group/bridge-angular/auth` | `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`, `SocialButtons`, `SecondStepForm`, `PasswordStrength` | `bridge guide angular sdk-auth` |
| `@nebulr-group/bridge-angular/profile` | `MyProfile`, `PasskeyManager`, `SecuritySettings`, `ChangePassword`, `ConnectedTools`, `RecheckDialog` | `bridge guide angular sdk-auth` |
| `@nebulr-group/bridge-angular/billing` | `PlanPicker`, `CurrentPlan`, `CurrentUsage`, `NextInvoice`, `BillingPortalButton`, `SubscriptionStatus`, `CheckoutNotice`, `Invoices`, `Addons`, `UpgradeDialog` | `bridge guide angular billing` |
| `@nebulr-group/bridge-angular/team` | `TeamPanel`, `MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm`, `ProfileForm`, `ActivityList` | `bridge guide angular team` |
| `@nebulr-group/bridge-angular/server` | `bridgeSession` | step 5 |

Inputs have the bridge-svelte prop names; callbacks are inputs that take a function; a snippet is an `<ng-template>`; a two-way prop is a model (`[(open)]`).
