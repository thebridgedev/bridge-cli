# Bridge Feature Flags — Master Integration Prompt (1.0)

You are integrating **Bridge feature flags** into a user's application, on the new Bridge and its 1.0 plugins: the flags-only path: the plugin's setup that flags run on and nothing more (the per-framework guide in Step 4 says what that is; in Next.js it is the sign-in setup's first three steps), no branding, billing or team components. Pages that were open before stay open. If the user also wants sign-in or billing, run `bridge guide` (the master) or `bridge guide billing` afterwards.

> **The one rule for app code: every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why (a privilege, a plan feature, a rollout). App code never reads the plan or a plan feature to decide what someone may see or do, and a flag's rule can be changed in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). Numbers are plan limits, and permission on one specific record stays in app code. `bridge guide fit-together` has the whole rule.

Flags are the standard way to control a route, an API endpoint, a feature or a piece of code. A feature a plan sells is listed on the plan and the flag's rule points at `bridge:billing.entitlement.<feature>`, never at plan names; access by who someone is is a rule on a privilege (preferred) or a role, never a role check in code. `bridge guide decision feature-control` has the questions to ask.

This master prompt orchestrates discovery and confirmation. The install commands and runnable code live in the per-framework guides on each 1.0 plugin's line; this master plans, they wire.

> **This is the 1.0 line.** Install the plugins from the `alpha` tag: `@nebulr-group/bridge-svelte@alpha`, `@nebulr-group/bridge-nestjs@alpha`, `@nebulr-group/bridge-auth-core@alpha`. Next.js, React, Angular and Express have their own: `@nebulr-group/bridge-nextjs@alpha`, `@nebulr-group/bridge-react@alpha`, `@nebulr-group/bridge-angular@alpha`, `@nebulr-group/bridge-express@alpha`. Each needs one setting, the app's issuer.

## How flags work in 1.0 (1-minute version)

**Bridge works out each flag for the caller; your code only reads the result.** The plugin asks Bridge for the results of the person who is signed in (their token says who they are, their workspace and its plan), and Bridge evaluates every rule against facts it holds itself: the person's role and privileges, the workspace's plan and plan features. Nothing the browser sends can make a rule match. A flag Bridge gave no result for is off, or gives the fallback you pass, so gates fail closed.

| Field | Values |
|---|---|
| state | `off` · `on` · `on-with-rule` |
| type | `boolean` (default) · `string` · `number` · `json` |
| on value / off value | typed by the type |
| rule | ordered branches of AND-ed conditions, the first match wins; a branch may give its value to a share of the people it matches (`--rollout`) |

The rule's attributes are Bridge's: `privileges`, `user.role`, `user.id`, `user.email`, `tenant.id`, `tenant.plan`, `bridge:billing.plan`, `bridge:billing.trial`, `bridge:billing.subscription.status`, `bridge:billing.entitlement.<feature>`. `bridge guide decision feature-control` has their exact values.

**Staying current.** In the browser, the plugin's Live connection hears when a flag, the plan or the session changes and reads the results again within a second; without a socket it polls. On a server, each request's results are read from Bridge for that request's caller, so a changed rule applies to the next request. No webhook carries flag changes: read them through the plugin.

## The helpers, per 1.0 plugin

| Where | Gate a page or route | Show or hide markup | A value in code |
|---|---|---|---|
| SvelteKit (`@nebulr-group/bridge-svelte`) | a route rule `{ match: '/reports', featureFlag: 'reports', redirectTo: '/' }` in `bridgeBootstrap()`, or `requireFlag('reports', { redirectTo: '/' })` in one page's `load` | `<FeatureFlag key="reports">…</FeatureFlag>` (`upgrade` for a plan-sold feature) | `useFlag('reports')` (`.value`, `.reason`), `flag('theme', 'light')` (a store) |
| SvelteKit server (`@nebulr-group/bridge-svelte/server`) | `requireFlag(event, 'reports')` in a `+server.ts` | — | `flagsFor(event)` |
| NestJS (`@nebulr-group/bridge-nestjs`) | `@RequireFlag('reports')` on the handler (also `{ any: [...] }`, `{ all: [...] }`), or a route rule with `featureFlag` | — | `@Flag('page-size', 20)` parameter, `@Flags()`, `BridgeService.flags(request)`; `BridgeService.flags.forVisitor()` for a caller who is not signed in |
| Any other JavaScript app (`@nebulr-group/bridge-auth-core`) | your router's guard calling `bridge.flags.enabled('reports')` | `bridge.flags.subscribe(render)` | `bridge.flags.get('theme', 'light')`, `bridge.flags.reason('reports')` |
| Its server (`@nebulr-group/bridge-auth-core/server`) | `(await bridge.flags.forRequest(request)).enabled('reports')` | — | `bridge.flags.forVisitor()` for a caller who is not signed in |

The server is where a gate is enforced: the backend plugin refuses the call (`402 FEATURE_NOT_IN_PLAN` when the plan is why, `403 FEATURE_OFF` otherwise). The browser shows or hides with the same flag and the same rule. Put the flag on both when the action calls the server.

## Step 0 — Sign in to Bridge

Install CLI 1.0 (`npm install -g @nebulr-group/bridge-cli@alpha`, or `npx @nebulr-group/bridge-cli@alpha …`) and run `bridge auth login` (the first time with `--server https://<the Bridge>`); the developer signs in and approves the CLI in the browser.

**Then choose the app.** Every later command acts on one app, and a new login has none chosen (`bridge app get` answers "No app is chosen."). `bridge auth whoami` says which app, if any. If the developer already has the app for this project, `bridge app list` shows them and `bridge app use <id>` picks it; ask which one when there are several. Otherwise `bridge app create --name "<project name>"` makes one and chooses it. (MCP: `list_apps`, `use_app`, `create_app`.)

**Connected through the Bridge MCP server instead?** Skip the login. Every CLI step has a tool:

| Operation | MCP | CLI |
|---|---|---|
| Every flag with its rule | `list_feature_flags` | `bridge flag list` |
| One flag | `get_flag` | `bridge flag get <key>` |
| Create a flag with its rule | `create_feature_flag` | `bridge flag create <key> --when "<attribute> <operator> <value>"` |
| Change a rule or values | `update_feature_flag` | `bridge flag update <key> …`, `bridge flag rule add <key> --when …` |
| On for everyone, or off (the kill switch) | `toggle_feature_flag` | `bridge flag on <key>`, `bridge flag off <key>` |
| What it gives someone | `evaluate_feature_flag` | `bridge flag eval <key> --context '<json>'` |
| This prompt | `get_integration_guide` (topic `flags-master`) | `bridge guide flags` |
| The per-framework guide (Step 4) | `get_integration_guide` (topic `feature-flags`) with the framework | `bridge guide flags --framework <name>` |

---

**At the end of this integration you will output a success message:** MESSAGE 3 (feature flags) of the integration success guide (MCP: `get_integration_guide` topic `integration-success`; CLI: `bridge guide integration-success`).

Track as you work:
- **`[project-name]`**: folder name and/or `package.json` name for each project
- **`[identity-source]`**: who the flags are worked out for: the signed-in person (Bridge sign-in), or visitors (only flags with no rule; any rule waits for sign-in)
- **`[what-i-actually-did]`**: high-level outcomes
- **`[what-i-changed]`**: every package installed, file modified, env var set, flag created
- **`[footprint]`**: as you make each edit, note its file and its changes, whether the file is new, and whether you modified any of the developer's existing code
- **`[see-every-change]`**: the git state of each project, recorded in Step 1 before your first edit

## Step 1 — Discover projects

Scan the current directory and its immediate subdirectories for `package.json` files. For each one:

1. **Package manager** from the lock file (`bun.lock`/`bun.lockb` → `bun`, `pnpm-lock.yaml` → `pnpm`, `yarn.lock` → `yarn`, else `npm`).
2. **Framework**: `@sveltejs/kit` → SvelteKit; `@nestjs/core` → NestJS (backend); `next` → Next.js (check it before `react`); `react` → React; `@angular/core` → Angular; `express` → Express (backend); any other JavaScript app → auth-core.
3. **Bridge 1.0 already installed?** A SvelteKit app that calls `bridgeBootstrap()` and renders `<BridgeBootstrap>` already has flags running: there is nothing to install or start. A NestJS app with `BridgeModule.forRoot(...)` has the flag decorators. A `@nebulr-group/bridge-*` below `1.0.0` is the 0.x line, which does not work with the new Bridge: the 1.0 plugin replaces it.
4. **Existing flag system?** `launchdarkly-*`, `@unleash/*`, `posthog-js`, `growthbook-*`: warn the user that Bridge flags run beside it unless they migrate.
5. **Record** for each project: path, type (frontend/backend), framework, package manager, existing flag system.
6. **Note the git state, before you edit anything.** Run `git status` in each project and record one of: clean; uncommitted changes already there (note which files); not a git repo, or no commits yet. Never run `git init`, `git add`, `git stash` or `git commit`, and do not ask the developer about git.

## Step 2 — Present findings and confirm

```
I found:

1. ./my-app-ui — SvelteKit (frontend, bun), Bridge 1.0 sign-in already set up
2. ./my-app-api — NestJS (backend, bun)

Which should I wire flags into? (all / by number)
```

Wait for confirmation. **Who are the flags for?** In 1.0 a flag is worked out for the signed-in person. Signed-out visitors see only flags with no rule; any rule waits for sign-in, whatever it reads (a privilege, role, user, workspace, plan, country or email, a segment or a percentage rollout). So a flag on a page visitors see before signing in gets no rule: on for everyone, or off. Ask only when the feature is on a public page.

## Step 3 — Read the app

```bash
bridge app get
bridge flag list
```

(MCP: `get_app`, `list_feature_flags`.) Note the issuer (`trust.issuer`; it is every plugin's one setting; MCP `get_environment_info` gives it as `issuer`) and the flags that already exist.

## Step 4 — Fetch the per-framework guide and follow it

```bash
bridge guide flags --framework <svelte|nestjs|nextjs|react|angular|express|javascript>
```

(`bridge guide <framework> feature-flags` is the same guide.) Never build on a framework's 0.x plugin.

Each per-framework guide covers: the install (nothing more when the plugin is already there for sign-in), where flags start, the helpers above with runnable code, flags for visitors, values other than on and off, and troubleshooting.

**Which flag? Ask when the developer has not said.** A request like "We want to set up Feature flags in this app with The Bridge" names no flag. When the developer named none and the app has no flags of its own yet (every key `bridge flag list` shows starts with `bridge-`: those are Bridge's standard flags, such as `bridge-billing-manage` and `bridge-team-manage`; and the code reads no flag), offer two ways in, in these words, and wait for the answer:

```
Just want to try flags? I can create a demo banner for you.
Or tell me what you want to switch and who should get it.
```

When the developer already said what to switch, skip the question and go to "Create the flag the developer asked for" below.

### The demo banner

Create the flag, off:

```bash
bridge flag create welcome-banner --description "Demo banner on the home page"
```

(MCP: `create_feature_flag` with `key: "welcome-banner"`, `state: "off"`.) A flag created with no rule starts off.

Put it at the top of the app's home page with the framework's flag component (the per-framework guide's "Gate markup"), and keep what is already on the page. The text is exactly "Welcome! The banner is on." while the flag is on and "The banner is off." while it is off.

SvelteKit, `src/routes/+page.svelte`:

```svelte
<script lang="ts">
  import { FeatureFlag } from '@nebulr-group/bridge-svelte';
</script>

<FeatureFlag key="welcome-banner">
  <p>Welcome! The banner is on.</p>
  {#snippet fallback()}
    <p>The banner is off.</p>
  {/snippet}
</FeatureFlag>
```

React, the component of the `/` route (`@nebulr-group/bridge-react`), and Next.js, `app/page.tsx` (`@nebulr-group/bridge-nextjs`; plain markup in both props works in a server component, no `'use client'` needed):

```tsx
import { FeatureFlag } from '@nebulr-group/bridge-react'; // Next.js: '@nebulr-group/bridge-nextjs'

<FeatureFlag flagKey="welcome-banner" fallback={<p>The banner is off.</p>}>
  <p>Welcome! The banner is on.</p>
</FeatureFlag>
```

Angular, the home component: add `FeatureFlag` from `@nebulr-group/bridge-angular` to the component's `imports`, then in its template:

```html
<bridge-feature-flag key="welcome-banner" [fallback]="bannerOff">
  <p>Welcome! The banner is on.</p>
</bridge-feature-flag>
<ng-template #bannerOff><p>The banner is off.</p></ng-template>
```

NestJS and Express have no home page. When a frontend is wired too, the banner goes on the frontend only. A backend on its own gets a public `GET /banner` endpoint, the per-framework guide's "Flags on a public route" example:

```ts
// NestJS: in an existing controller
import { Flag, Public } from '@nebulr-group/bridge-nestjs';

@Public()
@Get('banner')
banner(@Flag('welcome-banner', false) on: boolean) {
  return { message: on ? 'Welcome! The banner is on.' : 'The banner is off.' };
}
```

```ts
// Express: add { match: '/banner', public: true } to the rules passed to bridgeMiddleware
app.get('/banner', async (req, res, next) => {
  try {
    const flags = await bridge.flags.forRequest(req);
    res.json({ message: flags.enabled('welcome-banner') ? 'Welcome! The banner is on.' : 'The banner is off.' });
  } catch (error) {
    next(error);
  }
});
```

### What you should see

When the demo banner was built, put these steps right below Step 5's success message:

1. Open the app's home page (for a backend on its own: open `/banner` on the API's address). It shows "The banner is off."
2. Run `bridge flag on welcome-banner` (MCP: `toggle_feature_flag` with `key: "welcome-banner"`, `enabled: true`).
3. Reload the page (a NestJS API may answer visitors from a 10-second store: wait a few seconds).
4. It shows "Welcome! The banner is on."

`bridge flag off welcome-banner` turns it back off. If the home page asks for sign-in, sign in first; the banner reads the same either way.

### Create the flag the developer asked for

Create it with its rule, after asking who gets it (`bridge guide decision feature-control`):

```bash
bridge flag create reports --description "The reports page" --when "privileges contains reports:read"
bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"
bridge flag create new-editor --when "tenant.id in <workspace id>" --rollout 25
```

(MCP: `create_feature_flag` with the same rule.) Signed-out visitors see only flags with no rule; any rule waits for sign-in. A flag on for everyone can be read by anyone, so keep secrets, customer names and plan names out of flag keys and values.

**Order:** frontend first, then backend.

## Step 5 — Tell the developer what they just got

**Do not skip this step.** Fetch the integration success guide (MCP: `get_integration_guide` topic `integration-success`; CLI: `bridge guide integration-success`) and output its MESSAGE 3 (feature flags), personalised for what you actually did:

- Fill every `[placeholder]` by the guide's substitution rules. Count `[footprint]` from your record of each edit, never estimate; pick `[see-every-change]` from the git state you noted in Step 1; give each line of `[what-i-changed]` its size in changes
- Output MESSAGE 3 only: never the `WHICH MESSAGE TO SHOW` part, the MESSAGE headings or the substitution guide
- Group by project if both frontend and backend were integrated
- Do not write any text before the banner: start with the `█` character, unless the next rule applies
- **When a step did not go through** (the build or an install failed, say), the first line is a "Heads up:" line naming it, then the banner

After delivering the message, the flags integration is complete.
