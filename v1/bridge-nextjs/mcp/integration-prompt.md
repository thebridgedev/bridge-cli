# Bridge Next.js Integration (bridge-nextjs 1.0)

You are adding The Bridge to a Next.js app (App Router, Next.js 15 or 16, React 19) with `@nebulr-group/bridge-nextjs` 1.0. The sign-in, sign-up and password pages render inside the app's own layout. The sign-in session lives on the app's server, in two sealed HttpOnly cookies, and every page is decided by the same route rules before it renders. Route handlers check their caller with the same answers as every other Bridge backend.

For the topics beyond setup: `bridge guide nextjs sdk-auth` (sign-in pages), `bridge guide nextjs feature-flags`, `bridge guide nextjs billing`, `bridge guide nextjs team`, `bridge guide nextjs branding` (the look). With the MCP server: `get_integration_guide` with the topic (`auth` for sign-in) and `framework=nextjs`.

Every step below can be done with the Bridge MCP server or with the Bridge CLI 1.0 (`npx @nebulr-group/bridge-cli@alpha …`, or installed with `npm i -g @nebulr-group/bridge-cli@alpha`); each names both. Use the one you have.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, a route handler: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains users:write`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, a held unit on the server: `bridge guide nextjs billing`), and **permission on one specific record** stays in app code ("only the author edits their post").

In Next.js the gates are:

| What | The gate |
|---|---|
| A page | a route rule `{ match: '/reports', featureFlag: 'reports', redirectTo: '/' }` in the one `rules` array |
| A button, a panel, a nav link | `<FeatureFlag flagKey="reports">…</FeatureFlag>` |
| A route handler | `withBridge(handler, { featureFlag: 'reports' })` |
| A server component or server action | `await bridge.enabled({ headers: await headers() }, 'reports')` |

The browser shows or hides; the server enforces on every call. `bridge guide nextjs feature-flags` has each one.

## 1. Install (1.0 is in alpha)

```bash
npm install @nebulr-group/bridge-nextjs@alpha
```

Use the project's package manager (`pnpm add`, `yarn add`, `bun add`) with the same `@alpha` tag. Never install from `latest`: that is the 0.x line, which talks to the old Bridge and fails against this one. Remove any 0.x Bridge package and its settings (`NEXT_PUBLIC_BRIDGE_APP_ID`, `NEXT_PUBLIC_BRIDGE_API_BASE_URL` and the like). Nothing else to install: the package brings `@nebulr-group/bridge-react` and `@nebulr-group/bridge-auth-core` with it.

## 2. The settings: three lines in `.env.local`

| Setting | What it is | Where it comes from |
|---|---|---|
| `NEXT_PUBLIC_BRIDGE_ISSUER` | The app's issuer. Public: it names the app and gives no access | Bridge (step 2a) |
| `BRIDGE_APP_KEY` | The server's app key. Server only, never a `NEXT_PUBLIC_` name | Saved by a one-time code (step 2b); it never passes through you |
| `BRIDGE_SESSION_SECRET` | Seals the sign-in cookies. The app's own, 32 characters or more | You make it locally (step 2c) |

The server reads `NEXT_PUBLIC_BRIDGE_ISSUER` too (or `BRIDGE_ISSUER` when it is set), so the issuer is written once. There is no app id and no API base URL: every endpoint is read from the issuer. The issuer must be `https`, except `http://localhost` on the developer's machine.

### 2a. The issuer and the app's addresses

Use the dev server's real address (`http://localhost:3000` unless the project says otherwise). Open the app on `localhost`, never `127.0.0.1`: the session takes `127.0.0.1` for another site.

**CLI**, in the project root, after `bridge auth login` and choosing the app (`bridge app list`, then `bridge app use <id>` for one the developer has, or `bridge app create --name "<name>"` for a new one, which it chooses):

```bash
bridge app setup --url http://localhost:3000 --dotenv .env.local --var NEXT_PUBLIC_BRIDGE_ISSUER
```

It writes `NEXT_PUBLIC_BRIDGE_ISSUER` into `.env.local`, adds `http://localhost:3000` as the app's **browser-origin** address, and `http://localhost:3000/auth` as its **email-links** address, so the links in Bridge's emails (finishing sign-up, resetting a password, invites) land on the app's own sign-in pages.

**MCP**: `get_environment_info` gives the `issuer`; write `NEXT_PUBLIC_BRIDGE_ISSUER=<issuer>` into `.env.local`. Then `update_app` with `allowedOrigins` (it replaces the whole list: pass the existing origins from `get_app` plus `http://localhost:3000`) and `uiUrl` (`http://localhost:3000/auth`).

**Then the sign-in return, always.** The server finishes every sign-in at `/auth/session/callback`, and finishing a sign-up, an invite or a passkey link uses the app's default sign-in return. Register it and make it the default:

- CLI: `bridge app address add http://localhost:3000/auth/session/callback --use sign-in-return`, then `bridge app default-return http://localhost:3000/auth/session/callback`.
- MCP: `update_app` with `defaultCallbackUri` (`http://localhost:3000/auth/session/callback`), which also registers it as a sign-in return.

Production addresses are added the same way when the app goes live: `https://app.example.com` as browser-origin, `https://app.example.com/auth` as email-links, `https://app.example.com/auth/session/callback` as sign-in-return and default return (CLI `bridge app address add <url> --use <use>`; MCP `update_app`).

### 2b. The app key: a one-time code

The key never passes through you. Ask Bridge for a one-time code:

- MCP: `create_integration_key_code` (optional `name`, such as `"my-app dev server"`).
- CLI: `bridge key code --name "my-app dev server"`.

Both answer with a command: `npx @nebulr-group/bridge-cli@<version> key save --code <code> …`. Run that command exactly as given, once, in the project root, within 5 minutes. It writes `BRIDGE_APP_KEY` into `.env.local` (readable only by its owner, kept out of git) and prints only `saved`. Never open `.env.local` to read the key, print it or paste it anywhere. If the command fails, ask for a new code: a code works once. If Bridge answers `RECENT_SIGN_IN_NEEDED`, the developer signs in again (CLI `bridge auth login`; MCP: reconnect the server), then ask again.

The key holds what the server needs (the revocation list, flags, usage and limits) and nothing app-wide. A production key is the developer's: they make it in the Bridge dashboard and set it in their hosting.

### 2c. The session secret: made locally

Make it and write it in one step, without printing it:

```bash
node -e "require('fs').appendFileSync('.env.local','BRIDGE_SESSION_SECRET='+require('crypto').randomBytes(32).toString('base64url')+'\n',{mode:0o600})"
```

Run it once. Production gets its own secret in the hosting's settings; several, comma-separated with the newest first, rotate it.

## 3. The files

Five small files. Where the app uses `src/app`, put `rules.ts`, `proxy.ts` and `instrumentation.ts` in `src/`; otherwise in the project root, next to `app/`.

**`rules.ts`**: one array for the page guard and the proxy, so the two always decide alike.

```ts
export const rules = [
  { match: '/', public: true },
];
```

**`app/layout.tsx`**: the root layout keeps what it has; add the styles import and wrap `{children}`.

```tsx
import '@nebulr-group/bridge-nextjs/styles';
import './globals.css';
import { BridgeBootstrap } from '@nebulr-group/bridge-nextjs';
import { rules } from '@/rules';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <BridgeBootstrap issuer={process.env.NEXT_PUBLIC_BRIDGE_ISSUER!} rules={rules}>
          {children}
        </BridgeBootstrap>
      </body>
    </html>
  );
}
```

`@/rules` is the import alias a create-next-app project has; without it, import `rules` by its relative path.

**`app/auth/[[...path]]/page.tsx`**: every sign-in page.

```tsx
import { BridgeAuthRoutes } from '@nebulr-group/bridge-nextjs';

export default function Auth() {
  return <BridgeAuthRoutes />;
}
```

**`proxy.ts`** (Next.js 16; on Next.js 15 the file is `middleware.ts` and the export is `export const middleware`):

```ts
import { bridgeMiddleware } from '@nebulr-group/bridge-nextjs/server';
import { rules } from './rules';

export const proxy = bridgeMiddleware({ rules });
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff2?)$).*)'] };
```

**`instrumentation.ts`**:

```ts
export { register } from '@nebulr-group/bridge-nextjs/server';
```

That is the integration. What each piece does:

- **`<BridgeBootstrap>`** renders the app once Bridge is ready, starts flags and Live updates, follows the email links, and renders the "Confirm it is you" and upgrade dialogs. It brings its own `<Suspense>` boundary: add none around it, and leave the app's `cacheComponents` setting as the starter made it (on in a fresh Next.js 16 app; the package builds either way). Write no ready-state logic of your own; put the navigation and the shell inside it.
- **Everything is protected by default** (`defaultAccess: 'protected'`). The sign-in pages under `/auth` are always reachable; open other pages with `public: true` rules. In an app that already has pages, ask the developer which of them need sign-in: a page that was open before stays open (`public: true`) unless they say otherwise. A signed-out visitor on a protected page goes to `/auth/sign-in?redirectUri=…` before the page renders, and comes back to it afterwards.
- **The proxy** holds the sign-in session (its routes are `/auth/session/start`, `/callback`, `/token`, `/workspace`, `/sign-out`), renews it, decides every page load by the rules before anything renders, and passes the person's token on to route handlers, server components and server actions. Its matcher must cover every page, every route handler and `/auth/session/*`: keep the one above. It leaves out Next.js's own files and the images and fonts in `public/` (`/next.svg`, `/logo.png`), so they load for everyone, signed in or not; without that a visitor gets `401` for them and the open pages show broken images. Keep such files in `public/` and never give a route handler a path ending in one of those extensions.  A route the proxy did not see refuses a request that carries the session's cookies (`misconfigured`).
- **`instrumentation.ts`** makes the server's Bridge as the server starts. A server without `BRIDGE_APP_KEY` or `BRIDGE_SESSION_SECRET` stops with a message naming the missing setting; `next build` never needs them.
- **The styles import** gives Bridge's components their structure and default look. Keep it, also with Tailwind or a component library, and import it before the app's own stylesheet; make it match the app with `--bridge-*` tokens (step 5).
- **The `[[...path]]` page** serves every sign-in page: `/auth/sign-in`, `/auth/sign-up`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/set-password`, `/auth/invite`, `/auth/workspaces`, `/auth/magic-link`, `/auth/passkey-setup`, and, signed in, `/auth/profile` (the person's details and Security settings), `/auth/security` and `/auth/team`. Any other address under `/auth` renders nothing, so the app's own 404 shows.

**Route rules.** `match` is a path string; `*` stands for any run of characters in a page path (`/docs/*`). Keep the rules as plain strings, never a `RegExp`: the layout is a server component, and the proxy reads the same array. The first match wins. `public: true` opens a page to visitors. `featureFlag: 'key'` (or `{ any: [...] }` / `{ all: [...] }`) with `redirectTo` closes a page while the flag is off. Adding a flag to a path that already has a rule is an edit of that rule, not a new one. For a section with pages under it, write two rules: `{ match: '/reports', … }` and `{ match: '/reports/*', … }`.

**Server components cannot pass functions.** `<BridgeBootstrap>` and every Bridge component take data props from a server component. A prop that takes a function (`billing.upgradeDialog`, `frame` and `heading` on `<BridgeAuthRoutes>`, `fallback` as a function on `<FeatureFlag>`) is set in a client component of the app's own (`'use client'`).

## 4. Signed in, signing out, calling your route handlers

In a client component:

```tsx
'use client';
import { ProfileMenu, useSession } from '@nebulr-group/bridge-nextjs';

export function AccountArea() {
  const session = useSession();
  if (session.status !== 'signed-in') return <a href="/auth/sign-in">Sign in</a>;
  return <ProfileMenu />;
}
```

`<ProfileMenu>` is the account menu: the person's name, Profile, Security, Team (behind the `bridge-team-manage` flag), Subscription (behind `bridge-billing-manage`), the workspace switch and Sign out. For separate pieces: `<ProfileName />` and `<SignOutButton />`.

| You need | Use (client components) |
|---|---|
| Signed in? | `useSignedIn()` |
| The person | `useUser()` (`{ id, email, emailVerified }` or `null`), `useMe()` for the profile |
| The workspace | `useWorkspace()` (`{ id, name, logo, role, standing }` or `null`), `useWorkspaces()` for the list |
| The whole session | `useSession()` (`loading`, `signed-out` with a reason, `signed-in` with the user and workspace); its `workspace` is `{ id, standing, role, privileges }`: the person's role and privileges from the access token, for display and your own choices (such as showing the role next to the person's name), never a security check on the page: your server must check again (with a flag or the server Actor's privileges); they change at the next token renewal (minutes), not at once |
| Whether someone gets a feature | a flag: `<FeatureFlag flagKey>`, `useFlag(key)`, or a rule with `featureFlag` |
| How much of a limit is left | `useQuota(metric)`, `<QuotaGate metric>` (`bridge guide nextjs billing`) |
| The Bridge client, for your own screens | `getBridge()` |

The workspace's `role` is there to show, never to gate: gate on a flag.

In a server component (a page that only signed-in people reach renders for that person):

```tsx
import { bridge } from '@nebulr-group/bridge-nextjs/server';
import { headers } from 'next/headers';

export default async function Account() {
  const actor = await bridge.require({ headers: await headers() }, { public: true });
  return <h1>Signed in as {actor?.email}</h1>;
}
```

A route handler checks its caller with `withBridge`; the caller is `actor` (`{ kind, id, personId, workspaceId, email, … }`):

```ts
// app/api/projects/route.ts
import { withBridge } from '@nebulr-group/bridge-nextjs/server';

export const POST = withBridge(async (request, { actor }) => {
  const project = await createProject(actor!.workspaceId!, await request.json());
  return Response.json(project, { status: 201 });
});
```

Without options it needs a signed-in person (or a key) and answers the refusals itself (`401`, `403`, `503`). `{ featureFlag: 'reports' }` adds the flag, `{ accept: 'jwt' }` takes people only, `{ public: true }` opens it (then `actor` may be `null`). An API path that must be open to callers with no credential, such as a webhook, also gets a `public: true` rule in `rules.ts`, or the proxy refuses it first.

Call the app's route handlers from client components with `bridgeFetch`: it is `fetch` with the person's token and one retry after a `401`, and it opens the upgrade dialog when the route refuses at a plan limit with a `402`. Do not write a `fetchWithAuth` helper.

```ts
import { bridgeFetch } from '@nebulr-group/bridge-nextjs';

const res = await bridgeFetch('/api/projects', { method: 'POST', body: JSON.stringify(input) });
```

## 5. The look

The added pages must look like the rest of the app, not like Bridge's defaults. Read `bridge guide nextjs branding` and do what it says: read the app's own styling and set the matching `--bridge-*` tokens in the app's global stylesheet. Skip it only when the developer asks for Bridge's default look, or the app has no styling of its own (then say so in one line).

## Everything else the package exports

Reach for these before writing an equivalent; each is imported from `@nebulr-group/bridge-nextjs`.

| Component | Does | Guide |
|---|---|---|
| `BridgeAuthRoutes`, `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `MagicLinkLanding`, `PasskeySetupLanding`, `PasskeyManager`, `SocialButtons`, `SecondStepForm`, `SignOutButton`, `ProfileName`, `ProfileMenu`, `MyProfile`, `SecuritySettings` | Sign-in pages, the account menu and their parts | `bridge guide nextjs sdk-auth` |
| `BridgeBillingRoutes`, `PlanPicker`, `CurrentPlan`, `CurrentUsage`, `BillingPortalButton`, `SubscriptionStatus`, `BillingNotice`, `CheckoutNotice`, `QuotaBanner`, `QuotaGate`, `UpgradeDialog`, `Invoices` | Plans, checkout, the portal, notices and plan limits | `bridge guide nextjs billing` |
| `TeamPanel`, `MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm`, `ProfileForm` | Members, invites, roles, the workspace and the profile | `bridge guide nextjs team` |
| `FeatureFlag` | Markup behind a flag | `bridge guide nextjs feature-flags` |
| `LiveStatusBadge` | Whether Live updates are connected, for development builds | — |

From `@nebulr-group/bridge-nextjs/server`: `bridge` (`require`, `enabled`, `flags`, `count`, `quota`, `management`, `server`), `withBridge`, `bridgeMiddleware`, `register`, `verifyWebhook`.

## The finished integration

- `@nebulr-group/bridge-nextjs@alpha` installed; old auth packages and their settings removed.
- `.env.local` holds `NEXT_PUBLIC_BRIDGE_ISSUER`, `BRIDGE_APP_KEY` (saved by the code) and `BRIDGE_SESSION_SECRET` (made locally), and nothing else of Bridge's.
- The app's addresses: the dev origin as browser-origin, `<origin>/auth` as email-links, `<origin>/auth/session/callback` as sign-in-return and default return.
- `rules.ts`, `app/layout.tsx` (styles, `<BridgeBootstrap issuer rules>`), `app/auth/[[...path]]/page.tsx`, `proxy.ts` (or `middleware.ts` on 15) and `instrumentation.ts` as above.
- Every gate is a flag: rules with `featureFlag`, `<FeatureFlag>`, `withBridge({ featureFlag })`.
- The look follows the app (`bridge guide nextjs branding`).
- Client components call the app's route handlers through `bridgeFetch`.
