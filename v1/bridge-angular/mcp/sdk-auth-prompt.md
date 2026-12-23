# Bridge Angular — In-app Sign-in (bridge-angular 1.0)

You are adding sign-in to an Angular app with `@nebulr-group/bridge-angular` 1.0. The sign-in, sign-up and password pages render inside the app's own layout; the package serves every one of them from one route. If Bridge is not set up in the project yet, do `bridge guide angular` (MCP: `get_integration_guide topic=integration framework=angular`) first: install from the `alpha` tag, the issuer in `environment.ts`, `provideBridge` and `<bridge-bootstrap>`.

## The one rule for app code

**Every gate is best made a feature flag.** Who may see a page, a link or a button is a flag's rule (a privilege, a plan feature or a rollout), and it can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). Signed in or not is the one thing the route rules decide themselves (`public: true`). The browser shows or hides; the app's API checks the token on every call with a backend package (`bridge guide express`, `bridge guide nestjs`).

## Before you start: the app's settings in Bridge

- **Addresses.** The dev origin as a `browser-origin` and `<origin>/auth` as the `email-links` address: `bridge app address add <origin> --use browser-origin`, `bridge app address add <origin>/auth --use email-links` (MCP: `update_app` with `allowedOrigins`, which replaces the whole list, and `uiUrl`). The same for production. Without the email-links address, sign-up, reset and invite emails cannot reach the app's pages.
- **The default sign-in return.** Finishing a sign-up, an invite or a passkey link signs the person in through it, and without one Bridge refuses the last step (`redirect_uri is required: the app has no default sign-in return`): `bridge app address add <origin>/auth/callback --use sign-in-return`, then `bridge app default-return <origin>/auth/callback` (MCP: `update_app` with `defaultCallbackUri`).
- **Sign-in methods** are the developer's choice: ask which they want before changing any. `bridge auth methods list`, then `bridge auth methods enable <method>` / `disable <method>` with `password`, `magicLink` or `passkeys` (MCP: `get_auth_config`, `update_auth_methods`). Bridge refuses to switch off the last one. `bridge auth config` shows the current setup.
- **Passkeys** need every page address people sign in from registered as a `browser-origin`. One passkey works on every listed address of the same domain; `localhost` works for development.

The forms show exactly the methods the app's sign-in options list, so changing a method needs no code change.

### Social sign-in (Google, Microsoft, Apple, GitHub, LinkedIn, Facebook)

The forms show a button for each provider that is on; there is no code to write. Ask the developer which providers they want, then for each:

1. They make a client in the provider's console. **The provider's keys never go through you**: never ask for a client secret or an Apple key, and never run `bridge auth providers set` or the MCP tool `setup_social_provider` with them. The developer pastes them into the dashboard (Authentication › Login › the provider's card), or runs `bridge auth providers set <provider> …` in their own terminal; if they paste a key into the chat anyway, don't use it and send them to the dashboard. Either way Bridge shows the **return address** to register with the provider; `bridge auth providers list` (MCP: `get_auth_config`; you may run either) shows each provider's return address and state.
2. The command the developer runs, **Google, GitHub, LinkedIn, Facebook**: `--client-id <id> --client-secret <secret> --enable`.
3. **Microsoft**: also `--who-can-sign-in any|work|personal|directory` (default any; `directory` takes `--directory <id or domain>`, for the developer's own company only). In the Entra admin center: New registration with the matching account types, Redirect URI platform **Web**, the client secret's **Value** (not its ID), 24 months.
4. **Apple**: `--client-id <Services ID> --team-id <Team ID> --key-id <Key ID> --private-key-file <AuthKey.p8>`, no secret. On the Services ID: Domains and Subdomains and the Return URL Bridge prints. Register the app's email sender in Apple's Sign in with Apple for Email Communication, or people who hide their email get no invites or sign-in links. Apple refuses localhost.

Bridge links a provider to an existing account by email only when the provider proves the address; otherwise the person signs in their usual way once and the provider is added. A new person whose address the provider does not prove (Facebook, Microsoft personal and other companies' accounts) confirms it with Bridge's email link first.

## The one route

```ts
// src/app/app.routes.ts
import type { Routes } from '@angular/router';
import { BridgeAuthRoutes } from '@nebulr-group/bridge-angular';

export const routes: Routes = [
  { path: 'auth', children: BridgeAuthRoutes },
  // the app's own pages
];
```

| Page | What it does |
|---|---|
| `/auth/sign-in` | Email and password, a sign-in link by email, a passkey or a social provider, as the app offers them; then the workspace choice for a person in several, and the second step when the workspace asks for one |
| `/auth/sign-up` | Email, password and name. Bridge emails a link to prove the address; nothing is made before that |
| `/auth/verify-email` | Where the sign-up link lands: finishes the sign-up and signs in |
| `/auth/forgot-password` | Asks for a reset link |
| `/auth/set-password` | Where the reset link lands: sets a new password, then goes to sign-in |
| `/auth/invite` | Where an invite link lands: shows the workspace, then signs up or in and accepts |
| `/auth/workspaces` | Switches workspace while signed in |
| `/auth/magic-link` | Where a sign-in link lands |
| `/auth/passkey-setup` | Where a passkey setup link lands |
| `/auth/callback` | The default sign-in return; in hosted mode, where Bridge's page sends the person back |
| `/auth/profile`, `/auth/security`, `/auth/team` | The signed-in person's profile, their Security settings (passkeys, password, two-step), and the team panel; link to them from the account menu |

The pages load on first visit, in a chunk of their own. An unknown page under `/auth` falls through to the app's own `**` route.

Bridge's emails link to the email-links address with the token in the fragment (`https://app.example.com/auth#bridge=verify-email&token=…`); `provideBridge` sends the browser to the matching page, which takes the token and clears it from the address bar. The page a link opens shows one button, so a mail scanner that opens the link first spoils nothing. To move the pages, mount the route elsewhere (`{ path: 'account', children: BridgeAuthRoutes }`), set `provideBridge({ auth: { base: '/account' } })` to match, and register `<origin>/account` as the email-links address.

Where people land: `auth.afterSignIn` (default `/`) when there is no page to return to, `auth.afterSignOut` (default the sign-in page). The page to return to travels in `?redirectUri=` (`returnToParam`).

## Match the app's design, always

The pages render inside the app's root component, so they already take its font, text size and text colour. Then set the `--bridge-*` tokens from the app's own styling as `bridge guide angular branding` describes. Do not leave Bridge's defaults in an app that has a look of its own, and do not restyle Bridge's internals.

## Customising further: take the lowest rung that does the job

0. **The app's layout** around every page (nothing to do).
1. **Tokens**: `--bridge-*` in `src/styles.css` (`bridge guide angular branding`).
2. **Wording**: `provideBridge({ locale: 'de', messages: { 'login.submit': 'Anmelden' } })` for the whole app; `data: { messages }` on the `auth` route for the sign-in pages only; `[messages]` on one form. Twelve languages ship: Danish, Dutch, English, Finnish, French, German, Italian, Norwegian, Polish, Portuguese, Spanish and Swedish.
3. **Take over one page**: put the app's own route for it **before** the `auth` route; Angular takes the first route that matches, and the other pages keep working. Put Bridge's form inside with your own words:

   ```ts
   // src/app/app.routes.ts
   export const routes: Routes = [
     { path: 'auth/sign-in', component: SignInPage },   // before BridgeAuthRoutes, so it wins
     { path: 'auth', children: BridgeAuthRoutes },
   ];
   ```

   ```ts
   // src/app/sign-in-page.ts
   import { Component } from '@angular/core';
   import { SignInForm } from '@nebulr-group/bridge-angular/auth';

   @Component({
     selector: 'app-sign-in-page',
     imports: [SignInForm],
     template: `
       <h1>Welcome back</h1>
       <bridge-sign-in-form [heading]="null" />
     `,
   })
   export class SignInPage {}
   ```

   The forms, from `@nebulr-group/bridge-angular/auth`: `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`. Each takes `[messages]`, `class`, `style` and a `headingSnippet` `<ng-template>`; `SignInForm`, `SignUpForm`, `ForgotPassword` and `SetPassword` also take `heading` (`null` for none). `SignInForm` goes to the page the person came from after signing in, or calls `onSignIn` if you pass it (a function input: `[onSignIn]="signedIn"`). `SignUpForm`, `SetPassword` and `VerifyEmail` take `[passwordStrength]="false"` to leave out the strength meter; `PasswordStrength` is also a component of its own.
4. **Headless**: your own screen on `getBridge()`, with `errorMessage(error, translator())` for Bridge's words:

   ```ts
   import { getBridge, errorMessage, translator } from '@nebulr-group/bridge-angular';

   try {
     const step = await getBridge().signIn.start({ email, password });
     if (!step.done && step.next === 'workspace') await step.choose(step.workspaces[0].id);
   } catch (error) {
     this.message.set(errorMessage(error, translator()));
   }
   ```

`BridgeAuthRoutes` is a route, not a component, so bridge-svelte's `frame` and `heading` snippets have no Angular counterpart: rungs 0 and 3 cover the same needs.

## Bridge's hosted sign-in page, only when the developer asks

In-app sign-in, above, is the default: set it up unless the developer explicitly asks for Bridge's hosted sign-in page. If they do, respect that. Hosted mode keeps the same route; only the config changes:

```ts
provideBridge({ issuer: environment.bridgeIssuer, hosted: {} });
```

- `/auth/sign-in` then sends people to the page Bridge hosts for the app, and `/auth/callback` finishes the sign-in when they come back and goes on to where they were going. The other `/auth` pages keep working.
- `<origin>/auth/callback` must be a registered sign-in return (step "The default sign-in return" above already registered it; MCP `add_redirect_uri` for another), and the page's origin a `browser-origin`, for dev and production. `hosted: { redirectUri }` picks another registered return.
- The hosted page is styled with the app's branding stored in Bridge, not the `--bridge-*` tokens: `bridge branding update` (MCP: `update_branding`), with the app's colours and font.

## Signed in, signing out, switching workspace

`<bridge-profile-menu />` (from the main entry) is the usual top-right corner: Sign in and Sign up for a visitor; for a signed-in person their initials and name, Profile, Security, Team (behind `bridge-team-manage`), Subscription (behind `bridge-billing-manage`), the workspace switch and Sign out. `profileHref`, `securityHref`, `teamHref`, `subscriptionHref`, `signInHref` and `signUpHref` point a row at the app's own page, `null` or `false` leaves it out, and the `items` `<ng-template>` adds rows of the app's own (each with `role="menuitem"`, `tabindex="-1"` and `data-bridge-profile-menu-item`).

To place the pieces yourself:

```ts
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProfileName, SignOutButton, signedIn, workspace } from '@nebulr-group/bridge-angular';

@Component({
  selector: 'app-account-bar',
  imports: [RouterLink, ProfileName, SignOutButton],
  template: `
    @if (signedIn()) {
      <a routerLink="/auth/workspaces">{{ workspace()?.name }}</a>
      <bridge-profile-name />
      <bridge-sign-out-button />
    } @else {
      <a routerLink="/auth/sign-in">Sign in</a>
    }
  `,
})
export class AccountBar {
  protected readonly signedIn = signedIn;
  protected readonly workspace = workspace;
}
```

`<bridge-sign-out-button>` ends the session here, in every open tab and at Bridge. With nothing set, the person goes where the app's settings on Bridge say (an address with the `sign-out` use), else the app's sign-in page; `redirectTo="/goodbye"` goes to another page of the app, `[silent]="true"` stays on the page. In code, `logout({ redirectTo, silent })`. Switching workspace at `/auth/workspaces` moves every tab; flags, billing and the team panel follow. A session Bridge ends (a password reset elsewhere, removal from the workspace) sends the person to sign in again with a note saying why.

## Actions that want a recent sign-in

Some calls (making a key, changing sign-in settings, removing a workspace) are refused with `reauthenticate` when the sign-in is old. Wrap them; never send the person to sign in again:

```ts
import { withRecheck } from '@nebulr-group/bridge-angular';

await withRecheck(() => createKey(form));
```

The "Confirm it is you" dialog, rendered by `<bridge-bootstrap>`, asks once and runs the call again. A cancel rejects with `BridgeError` kind `cancelled`. `confirmItIsYou()` opens the dialog on its own.

## Passkeys on a settings page

`/auth/security` already has them. On a page of the app's own:

```ts
import { Component } from '@angular/core';
import { PasskeyManager } from '@nebulr-group/bridge-angular/profile';

@Component({
  selector: 'app-security',
  imports: [PasskeyManager],
  template: `<bridge-passkey-manager />`,
})
export class SecurityPage {}
```

## Keeping the session out of the browser's storage

`provideBridge({ storage: 'memory' })` keeps the session in the page's memory only; a reload signs in again. The default `'local'` keeps it in `localStorage`. Choose memory only when the developer asks. An SSR app with the server session keeps nothing in `localStorage` either way.

## Apps rendered on the server

In an app with the server sign-in session (`bridge guide angular`, step 5), the same pages work: `/auth/sign-in` and `/auth/sign-up` start each sign-in on the server (under `/auth/session`) and sign in on its request, with the app's own forms or, when the app's setting at Bridge (`bridge app sign-in --location hosted`; MCP `update_your_app` `signInLocation`) or the `hosted` option says so, on Bridge's hosted page. "Sign in with your phone" is not offered there. `<origin>/auth/session/callback` must be a registered sign-in return.
