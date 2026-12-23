# Bridge Next.js — In-app Sign-in (bridge-nextjs 1.0)

You are adding sign-in to a Next.js app (App Router) with `@nebulr-group/bridge-nextjs` 1.0. The sign-in, sign-up and password pages render inside the app's own layout from one page file; the sign-in session lives on the app's server, held by the proxy. If Bridge is not set up in the project yet, do `bridge guide nextjs` (MCP: `get_integration_guide topic=integration framework=nextjs`) first: install from the `alpha` tag, the three settings, `rules.ts`, `<BridgeBootstrap>`, `proxy.ts` and `instrumentation.ts`.

## The one rule for app code

**Every gate is best made a feature flag.** Who may see a page, a link or a button is a flag's rule (a privilege, a plan feature or a rollout), and it can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). Signed in or not is the one thing the route rules decide themselves (`public: true`). The proxy decides each page before it renders; route handlers check the caller with `withBridge` or `bridge.require` from `@nebulr-group/bridge-nextjs/server`.

## Before you start: the app's settings in Bridge

Each with the MCP server or the CLI 1.0:

- **Addresses.** The dev origin as a `browser-origin`, `<origin>/auth` as the `email-links` address. CLI: `bridge app setup --url <dev origin> --dotenv .env.local --var NEXT_PUBLIC_BRIDGE_ISSUER` does both and writes the issuer; later `bridge app address add <url> --use browser-origin` and `bridge app address add <url>/auth --use email-links` for production. MCP: `update_app` with `allowedOrigins` (replaces the whole list: pass the existing origins from `get_app` plus the new one) and `uiUrl`. Without the email-links address, sign-up, reset and invite emails cannot reach the app's pages.
- **The sign-in return.** The server finishes every sign-in at `<origin>/auth/session/callback`, and finishing a sign-up, an invite or a passkey link goes through the app's default sign-in return. CLI: `bridge app address add <origin>/auth/session/callback --use sign-in-return`, then `bridge app default-return <origin>/auth/session/callback`. MCP: `update_app` with `defaultCallbackUri`.
- **Sign-in methods** are the developer's choice: ask which they want before changing any. CLI: `bridge auth methods list`, then `bridge auth methods enable <method>` / `disable <method>` with `password`, `magicLink` or `passkeys`; `bridge auth config` shows the current setup. MCP: `get_auth_config`, `update_auth_methods`. Bridge refuses to switch off the last one.
- **Passkeys** need every page address people sign in from registered as a `browser-origin`.

The forms show exactly the methods the app's sign-in options list, so changing a method needs no code change.

### Social sign-in (Google, Microsoft, Apple, GitHub, LinkedIn, Facebook)

The forms show a button for each provider that is on; there is no code to write. Ask the developer which providers they want, then for each:

1. They make a client in the provider's console. **The provider's keys never go through you**: never ask for a client secret or an Apple key, and never run `bridge auth providers set` or the MCP tool `setup_social_provider` with them. The developer pastes them into the dashboard (Authentication › Login › the provider's card), or runs `bridge auth providers set <provider> …` in their own terminal; if they paste a key into the chat anyway, don't use it and send them to the dashboard. Bridge shows the **return address** to register with the provider; `bridge auth providers list` (MCP: `get_auth_config`) shows each provider's return address and state, and you may read it.
2. The command the developer runs, **Google, GitHub, LinkedIn, Facebook**: `--client-id <id> --client-secret <secret> --enable`.
3. **Microsoft**: also `--who-can-sign-in any|work|personal|directory` (default any; `directory` takes `--directory <id or domain>`). In the Entra admin center: New registration with the matching account types, Redirect URI platform **Web**, the client secret's **Value** (not its ID), 24 months.
4. **Apple**: `--client-id <Services ID> --team-id <Team ID> --key-id <Key ID> --private-key-file <AuthKey.p8>`, no secret. On the Services ID: Domains and Subdomains and the Return URL Bridge prints. Register the app's email sender in Apple's Sign in with Apple for Email Communication, or people who hide their email get no invites or sign-in links. Apple refuses localhost: use a deployed address.

Rules the developer should know: Bridge links a provider to an existing account by email only when the provider proves the address; otherwise the person signs in their usual way once and the provider is added. A new person whose address the provider does not prove (Facebook, Microsoft personal and other companies' accounts) confirms it with Bridge's email link first.

## The one page file

```tsx
// app/auth/[[...path]]/page.tsx
import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';

export default function Auth() {
  return <BridgeAuthRoutes />;
}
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
| `/auth/profile`, `/auth/security`, `/auth/team` | Signed in: the person's profile and Security settings (passkeys, password, two-step), and the team panel |

Bridge's emails link to the email-links address with the token in the fragment (`https://app.example.com/auth#bridge=verify-email&token=…`); `<BridgeBootstrap>` sends the browser to the matching page, which takes the token and clears it from the address bar. The sign-in pages are always open, whatever the rules say; the proxy lets them through.

Where people land: `auth={{ afterSignIn: '/dashboard' }}` on `<BridgeBootstrap>` (default `/`) when there is no page to return to; `afterSignOut` (default the sign-in page), such as `auth={{ afterSignOut: '/goodbye' }}`. The page to return to travels in `?redirectUri=`.

## Match the app's design, always

The pages render inside the app's root layout, so they already take its navigation, font and text colour. Then set the `--bridge-*` tokens from the app's own styling as `bridge guide nextjs branding` describes. Do not leave Bridge's defaults in an app that has a look of its own, and do not restyle Bridge's internals.

## Customising further: take the lowest rung that does the job

0. **The app's layout** around every page (nothing to do).
1. **Tokens**: `--bridge-*` in the app's global CSS (`bridge guide nextjs branding`).
2. **Frame and headings**: `<BridgeAuthRoutes>` takes `frame(page, form)` around every page and `heading(page)`. They are functions, so the page file becomes a client component:

   ```tsx
   // app/auth/[[...path]]/page.tsx
   'use client';
   import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';

   export default function Auth() {
     return (
       <BridgeAuthRoutes
         frame={(page, form) => <div className="split"><aside>Acme</aside>{form}</div>}
         heading={(page) => <h2>{page === 'sign-in' ? 'Welcome back' : 'Acme'}</h2>}
       />
     );
   }
   ```

3. **Take over one page**: `app/auth/sign-in/page.tsx` wins over `[[...path]]`. Put the form inside with your own words:

   ```tsx
   import { SignInForm } from '@nebulr-group/bridge-nextjs';

   export default function SignIn() {
     return (
       <>
         <h1>Welcome back</h1>
         <SignInForm heading={null} />
       </>
     );
   }
   ```

   The forms are `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`. `SignInForm`, `SignUpForm`, `ForgotPassword` and `SetPassword` take `heading` (`null` for none); all but `WorkspaceChooser` take `headingSnippet` (a node); each takes `messages`, `className` and `style`. `SignInForm` also takes `showSignupLink`, `signupHref`, `showForgotPassword`, `forgotPasswordHref`, `showLogo` and `onSignIn` (a function: client component). `SignUpForm`, `SetPassword` and `VerifyEmail` take `passwordStrength={false}` to leave out the strength meter; `PasswordStrength` is also exported for an app's own form.
4. **Headless**: your own client component on `getBridge()`, with `errorMessage(error, translator())` for Bridge's words:

   ```tsx
   'use client';
   import { getBridge, errorMessage, translator } from '@nebulr-group/bridge-nextjs';

   try {
     const step = await getBridge().signIn.start({ email, password });
     if (!step.done && step.next === 'workspace') await step.choose(step.workspaces[0].id);
   } catch (error) {
     setMessage(errorMessage(error, translator()));
   }
   ```

Wording and language: `locale="de"` and `messages={{ 'login.submit': 'Anmelden' }}` on `<BridgeBootstrap>`; a form's own `messages` prop changes one form. Twelve languages ship.

## Bridge's hosted sign-in page, only when the developer asks

In-app sign-in, above, is the default: set it up unless the developer explicitly asks for Bridge's hosted sign-in page. If they do, respect that. Hosted mode keeps the same files; only one prop changes:

```tsx
<BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={rules} hosted={{}}>
```

- `/auth/sign-in` then sends people to the page Bridge hosts for the app (its address comes from the issuer), and the server finishes the sign-in at `/auth/session/callback`, the sign-in return already registered. The other `/auth` pages keep working.
- The hosted page is styled with the app's branding stored in Bridge, not the `--bridge-*` tokens: `bridge branding update` (MCP: `update_branding`), with the app's colours and font.

## Signed in, signing out, switching workspace

```tsx
'use client';
import { ProfileName, SignOutButton, useSignedIn, useWorkspace } from '@nebulr-group/bridge-nextjs';

export function Account() {
  const signedIn = useSignedIn();
  const workspace = useWorkspace();
  if (!signedIn) return <a href="/auth/sign-in">Sign in</a>;
  return (
    <>
      <a href="/auth/workspaces">{workspace?.name}</a>
      <ProfileName />
      <SignOutButton />
    </>
  );
}
```

Or the whole account menu in one: `<ProfileMenu />` (profile, security, team and subscription rows behind their standard flags, the workspace switch, sign out).

`<SignOutButton>` ends the session on the server, in every open tab and at Bridge, and clears the cookies; `redirectTo` overrides `afterSignOut`. Switching workspace at `/auth/workspaces` moves every tab; flags, billing and the team panel follow. A session Bridge ends (a password reset elsewhere, removal from the workspace) is refused within seconds and sends the person to sign in again with a note saying why.

On the server, a server component, server action or route handler reads who is signed in from the request the proxy passed on:

```ts
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

const actor = await bridge.require({ headers: await headers() }, { public: true }); // null when signed out
```

## Actions that want a recent sign-in

Some calls (making a key, changing sign-in settings, removing a workspace) are refused with `reauthenticate` when the sign-in is old. Wrap them in a client component; never send the person to sign in again:

```ts
import { withRecheck } from '@nebulr-group/bridge-nextjs';

await withRecheck(() => createKey(form));
```

The "Confirm it is you" dialog, rendered by `<BridgeBootstrap>`, asks once and runs the call again. A cancel rejects with `BridgeError` kind `cancelled`.

## Passkeys on a settings page

`/auth/security` already has them. On a page of your own:

```tsx
import { PasskeyManager } from '@nebulr-group/bridge-nextjs';

export default function Passkeys() {
  return <PasskeyManager />;
}
```

## The finished sign-in

- One `app/auth/[[...path]]/page.tsx` with `<BridgeAuthRoutes />`, and no other page under `/auth` that only renders a Bridge form.
- The email-links address is `<origin>/auth`, and `<origin>/auth/session/callback` is a sign-in return and the default return, for dev and production.
- The sign-in methods are the ones the developer chose.
- The pages match the app's design through tokens (`bridge guide nextjs branding`).
- Sign-out uses `<SignOutButton>` or `<ProfileMenu>`; actions that want a recent sign-in use `withRecheck`.
- In-app sign-in, unless the developer asked for the hosted page (then `hosted={{}}`).
