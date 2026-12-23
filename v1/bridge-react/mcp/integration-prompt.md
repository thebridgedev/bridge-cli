# Bridge React Integration (bridge-react 1.0)

You are adding The Bridge to a React app that runs in the browser (React 18 or 19, such as a Vite app with React Router) with `@nebulr-group/bridge-react` 1.0. The whole integration is one setting, the issuer, and two components. Sign-in happens inside the app: the sign-in, sign-up and password pages render in the app's own layout, and the package draws every one of them itself.

**Next.js is not this guide.** A Next.js app uses `@nebulr-group/bridge-nextjs`, which builds on this package and adds the server side: `bridge guide nextjs` (MCP: `get_integration_guide topic=integration framework=nextjs`).

For the topics beyond setup: `bridge guide react sdk-auth` (sign-in pages), `bridge guide react feature-flags`, `bridge guide react billing`, `bridge guide react team`, `bridge guide react branding` (the look). With the MCP server: `get_integration_guide` with the topic (`auth` for sign-in) and `framework=react`.

Every step below can be done with the Bridge MCP server or with the Bridge CLI 1.0 (`npx @nebulr-group/bridge-cli@alpha …`, or installed with `npm i -g @nebulr-group/bridge-cli@alpha`); each names both. Use the one you have.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, a held unit on the server), and **permission on one specific record** stays in app code ("only the author edits their post").

In React: a piece of UI is `<FeatureFlag flagKey="…">`; a page is a route rule `{ match: '/admin', featureFlag: 'admin-area', redirectTo: '/' }`; a nav link is the same `<FeatureFlag>` around the link. The browser shows or hides; the app's API enforces the same flag on every call with a backend package (`bridge guide nestjs`, `bridge guide express`, or `bridge guide javascript server` for any other JavaScript server).

## 1. Install (1.0 is in alpha)

```bash
npm install @nebulr-group/bridge-react@alpha
```

Use the project's package manager (`pnpm add`, `yarn add`, `bun add`) with the same `@alpha` tag. Never install from `latest`: that is the 0.x line, which talks to the old Bridge and fails against this one. Remove any 0.x Bridge package and its settings (`VITE_BRIDGE_APP_ID`, an API base URL and the like). Nothing else to install: the package brings `@nebulr-group/bridge-auth-core` with it.

## 2. The one setting: the issuer, and the app's addresses

The issuer is public: it names the app and gives no access. It goes in `.env` under the name the bundler puts into the page; with Vite that is `VITE_BRIDGE_ISSUER`. There is no app id, no API base URL and no key in a React app: every endpoint is read from the issuer. The issuer must be `https`, except `http://localhost` on the developer's machine.

Use the dev server's real address (Vite's is `http://localhost:5173`).

**CLI**, in the project root, after `bridge auth login` and choosing the app (`bridge app list`, then `bridge app use <id>` for one the developer has, or `bridge app create --name "<name>"` for a new one, which it chooses):

```bash
bridge app setup --url http://localhost:5173 --var VITE_BRIDGE_ISSUER
```

It writes `VITE_BRIDGE_ISSUER` into `.env`, adds `http://localhost:5173` as the app's **browser-origin** address, and `http://localhost:5173/auth` as its **email-links** address, so the links in Bridge's emails (finishing sign-up, resetting a password, invites) land on the app's own sign-in pages.

**MCP**: `get_environment_info` gives the `issuer`; write `VITE_BRIDGE_ISSUER=<issuer>` into `.env`. Then `update_app` with `allowedOrigins` (it replaces the whole list: pass the existing origins from `get_app` plus `http://localhost:5173`) and `uiUrl` (`http://localhost:5173/auth`).

**Then the app's default sign-in return, always.** Finishing a sign-up, an invite or a passkey link signs the person in through the app's default sign-in return; an app without one refuses the last step of every sign-up with `redirect_uri is required: the app has no default sign-in return`. The package serves it at `/auth/callback`:

- CLI: `bridge app address add http://localhost:5173/auth/callback --use sign-in-return`, then `bridge app default-return http://localhost:5173/auth/callback`.
- MCP: `update_app` with `defaultCallbackUri` (`http://localhost:5173/auth/callback`), which also registers it as a sign-in return.

Production addresses are added the same way when the app goes live: `https://app.example.com` as browser-origin, `https://app.example.com/auth` as email-links, `https://app.example.com/auth/callback` as sign-in-return and default return (CLI `bridge app address add <url> --use <use>`; MCP `update_app`).

```env
# .env
VITE_BRIDGE_ISSUER=https://…/identity-access/apps/<app id>
```

## 3. Wrap the app, and mount the sign-in pages

React Router shown; TanStack Router and Wouter give the same `location` and `navigate` shapes. An app that has no router yet (a fresh Vite app) adds React Router 7 first:

```bash
npm install react-router@7
```

Without any router, leave out `location` and `navigate` and render `<BridgeAuthRoutes />` whenever the address is under `/auth`: Bridge then moves the browser's history itself, and `<BridgeAuthRoutes />` draws the page for the address it is on.

```tsx
// src/main.tsx
import '@nebulr-group/bridge-react/styles';
import './index.css';
import { BridgeAuthRoutes, BridgeBootstrap } from '@nebulr-group/bridge-react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router';

const rules = [{ match: '/', public: true }];

function App() {
  return (
    <BridgeBootstrap
      issuer={import.meta.env.VITE_BRIDGE_ISSUER}
      rules={rules}
      location={useLocation()}
      navigate={useNavigate()}
    >
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/auth/*" element={<BridgeAuthRoutes />} />
        {/* the app's own routes */}
      </Routes>
    </BridgeBootstrap>
  );
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
```

In an app that already has a router and a root component, keep them: wrap the existing routes in `<BridgeBootstrap>` inside the router, and add the `/auth/*` route.

That is the integration. What each piece does:

- **`<BridgeBootstrap>`** renders the app once Bridge is ready, starts flags and Live updates, follows the email links, guards every route, and renders the "Confirm it is you" and upgrade dialogs. Write no ready-state logic of your own; put the navigation and the shell inside it. Pass the router's `location` and `navigate` so the router sees every navigation Bridge makes.
- **Everything is protected by default** (`defaultAccess: 'protected'`). The sign-in pages under `/auth` are always reachable; open other pages with `public: true` rules. In an app that already has pages, ask the developer which of them need sign-in: a page that was open before stays open (`public: true`) unless they say otherwise. A signed-out visitor on a protected page goes to `/auth/sign-in?redirectUri=…` and comes back to that page afterwards.
- **The styles import** gives Bridge's components their structure and default look. Keep it, also with Tailwind or a component library, and import it before the app's own stylesheet; make it match the app with `--bridge-*` tokens (step 5).
- **The `/auth/*` route** serves every sign-in page: `/auth/sign-in`, `/auth/sign-up`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/set-password`, `/auth/invite`, `/auth/workspaces`, `/auth/magic-link`, `/auth/passkey-setup`, `/auth/callback`, and, signed in, `/auth/profile` (the person's details and Security settings), `/auth/security` and `/auth/team`. Any other address under `/auth` renders nothing, so the router's own 404 shows.

**Route rules.** `match` is an exact path, a path with `*` (`'/docs/*'`, any run of characters) or a `RegExp`; the first match wins. `public: true` opens a page to visitors. `featureFlag: 'key'` (or `{ any: [...] }` / `{ all: [...] }`) with `redirectTo` closes a page while the flag is off. Adding a flag to a path that already has a rule is an edit of that rule, not a new one. Define the array outside the component (or memoise it), so it is not a new array on every render.

## 4. Signed in, signing out, calling your API

```tsx
import { ProfileMenu, useSession } from '@nebulr-group/bridge-react';

function AccountArea() {
  const session = useSession();
  if (session.status !== 'signed-in') return <a href="/auth/sign-in">Sign in</a>;
  return <ProfileMenu />;
}
```

`<ProfileMenu>` is the account menu: the person's name, Profile, Security, Team (behind the `bridge-team-manage` flag), Subscription (behind `bridge-billing-manage`), the workspace switch and Sign out. For separate pieces: `<ProfileName />` and `<SignOutButton />`.

| You need | Use |
|---|---|
| Signed in? | `useSignedIn()` |
| The person | `useUser()` (`{ id, email, emailVerified }` or `null`), `useMe()` for the profile |
| The workspace | `useWorkspace()` (`{ id, name, logo, role, standing }` or `null`), `useWorkspaces()` for the list |
| The whole session | `useSession()` (`loading`, `signed-out` with a reason, `signed-in` with the user and workspace); its `workspace` is `{ id, standing, role, privileges }`: the person's role and privileges from the access token, for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once |
| Whether someone gets a feature | a flag: `<FeatureFlag flagKey>`, `useFlag(key)`, or a route rule with `featureFlag` (`bridge guide react feature-flags`) |
| How much of a limit is left | `useQuota(metric)`, `<QuotaGate metric>` (`bridge guide react billing`) |
| Any store by name | `useStore(store)` (`session`, `flags`, `billing`, `usage`, …) |
| The Bridge client, for your own screens | `getBridge()` |

The workspace's `role` is there to show, never to gate: gate on a flag.

Call the app's own API with `bridgeFetch`: it is `fetch` with the person's token and one retry after a `401`, and it opens the upgrade dialog when the API refuses at a plan limit with a `402`. It sends the token only to the page's own origin, Bridge, and the `tokenOrigins` you list (`tokenOrigins={['https://api.example.com']}` on `<BridgeBootstrap>`). Do not write a `fetchWithAuth` helper.

```ts
import { bridgeFetch } from '@nebulr-group/bridge-react';

const res = await bridgeFetch('/api/projects', { method: 'POST', body: JSON.stringify(input) });
```

The server side of that call checks the token: a NestJS backend with `@nebulr-group/bridge-nestjs@alpha` (`bridge guide nestjs`), an Express backend with `@nebulr-group/bridge-express@alpha` (`bridge guide express`), or any other JavaScript server with `@nebulr-group/bridge-auth-core@alpha` (`bridge guide javascript server`). That server, not the React app, holds the app key.

## 5. The look

The added pages must look like the rest of the app, not like Bridge's defaults. Read `bridge guide react branding` and do what it says: read the app's own styling and set the matching `--bridge-*` tokens in the app's global stylesheet. Skip it only when the developer asks for Bridge's default look, or the app has no styling of its own (then say so in one line).

## Everything else the package exports

Reach for these before writing an equivalent; each is imported from `@nebulr-group/bridge-react`.

| Component | Does | Guide |
|---|---|---|
| `BridgeAuthRoutes`, `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`, `PasskeyManager`, `SocialButtons`, `SecondStepForm`, `SignOutButton`, `ProfileName`, `ProfileMenu`, `MyProfile`, `SecuritySettings` | Sign-in pages, the account menu and their parts | `bridge guide react sdk-auth` |
| `BridgeBillingRoutes`, `PlanPicker`, `CurrentPlan`, `CurrentUsage`, `BillingPortalButton`, `SubscriptionStatus`, `BillingNotice`, `CheckoutNotice`, `QuotaBanner`, `QuotaGate`, `UpgradeDialog`, `Invoices` | Plans, checkout, the portal, notices and plan limits | `bridge guide react billing` |
| `TeamPanel`, `MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm`, `ProfileForm` | Members, invites, roles, the workspace and the profile | `bridge guide react team` |
| `FeatureFlag` | Markup behind a flag | `bridge guide react feature-flags` |
| `LiveStatusBadge` | Whether Live updates are connected, for development builds | — |

## The finished integration

- `@nebulr-group/bridge-react@alpha` installed; old auth packages and their settings removed.
- `.env` holds `VITE_BRIDGE_ISSUER` (or the bundler's public name for it), and nothing else of Bridge's.
- The app's addresses: the dev origin as browser-origin, `<origin>/auth` as email-links, `<origin>/auth/callback` as sign-in-return and default return.
- The styles imported, the routes inside `<BridgeBootstrap issuer rules location navigate>`, and a `/auth/*` route rendering `<BridgeAuthRoutes />`.
- Every gate is a flag: rules with `featureFlag`, `<FeatureFlag>`, and the flag again on the API.
- The look follows the app (`bridge guide react branding`).
- Calls to the app's own API go through `bridgeFetch`.
