# Changelog

## [Unreleased]

## [1.0.0-alpha.28] - 2026-12-23

### Changed

- **`bridge check gates` says who checks again.** On the page the signed-in person's role and privileges are never a security check: your server must check again (with a flag or the server Actor's privileges). The report and the role finding's advice used to say "the server always checks again", which read as if Bridge checked the developer's own endpoints.

## [1.0.0-alpha.27] - 2026-12-23

### Changed

- **Reading the signed-in person's role and privileges is no longer a finding of `bridge check gates`.** Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and the app's owner can change it in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: the server always checks again. `check gates` still lists direct plan and plan-feature checks and removed gate APIs (`@RequireRole`, `protect({ role })`), with the flag to use instead.

## [1.0.0-alpha.26] - 2026-12-21

### Fixed

- **SSR decides the server session, not server files (TBP-1363).** `bridge app setup` registered the session's sign-in return (`/auth/session/callback`) and, on SvelteKit 3, declared `BRIDGE_SESSION_SECRET` for any app with a `hooks.server`, `+layout.server` or `+page.server` file. Now that is only when SvelteKit builds the pages on the server: the app has pages, its root `+layout` does not say `ssr = false`, it is not built with adapter-static, and it has one of those files. An app with SSR off and its own API routes, or SvelteKit as an API with no pages, gets the app key only. `bridge key create` writes `BRIDGE_SESSION_SECRET` on the same rule (a fresh starter with pages only gets none until the session's files are there).

## [1.0.0-alpha.25] - 2026-12-21

### Changed

- **`bridge key create` writes the key to your project (TBP-1363).** `bridge key create --name "API server"` writes the new key to `.env` as `BRIDGE_APP_KEY` (`.env.local` for Next.js, or `--file`), the way `bridge key save` does: the file readable only by you (0600), added to `.gitignore` when git would not ignore it, a file git tracks refused, and a key already in the file kept unless you pass `--replace`. Every refusal comes before the key is made. The key is no longer printed; the result names the file (`envFile`, `variable`). `--no-file` keeps the old way: no file, the key shown once, for a key that goes straight into a secrets store. `--dir` names the project's folder.
- **`bridge key create` writes the session secret too.** In a SvelteKit app that builds its pages on the server (SSR on: it has pages, its root `+layout` does not say `ssr = false`, and it is not built with adapter-static) it also writes `BRIDGE_SESSION_SECRET` (32 random bytes, base64url), which `bridgeHandle({ session: true })` reads, when the file has none. It is never shown and never replaced (a new secret would sign everyone out). An SSR-off app (with or without its own `+server` routes) and an API with no pages get none. `--session` asks for it in any project, `--no-session` leaves it out; `--session` with `--no-file` is refused before a key is made.

## [1.0.0-alpha.24] - 2026-12-21

### Changed

- `bridge flag create --public` and `bridge flag update --public|--private` are no longer needed: Bridge now gives a signed-out visitor every flag that is on and whose rules don't depend on who is signed in. The options are still accepted, so scripts keep working, and are no longer listed in help (TBP-1357).

## [1.0.0-alpha.23] - 2026-12-18

### Fixed

- `bridge app setup` registers only the app addresses the project's Bridge package guide (its about.json) lists, filled in from `--url` and respecting `when` (an address for server rendering only with `--server-code rendering` or SvelteKit server files), and sets the guide's default sign-in return when the app has none; a backend-only package such as bridge-nestjs or bridge-express gets none. The package is found as `app create` and `doctor` find it (package.json next to the env file, or `--framework`). `--url` no longer defaults to `http://localhost:5173`: without it, or with no package found, no addresses are registered and `bridge doctor --url <address>` is named. The issuer is written under the name the package reads (`BRIDGE_ISSUER` for NestJS and Express); `--auth-path` is refused for a package with no email-links address (TBP-1348).

## [1.0.0-alpha.22] - 2026-12-18

### Fixed

- `bridge app create` takes the app's addresses from the project's Bridge package guide (its about.json), never from a guess. With the framework known (package.json in `--dir`, or `--framework`) and `--url`, it registers exactly the addresses the package lists, and none for a backend-only package such as bridge-nestjs or bridge-express; an address listed only `when` something applies is a note. `--sign-in-return`, `--email-links` and `--browser-origin` take only the exact address the guide names, and are refused otherwise. With no framework known it registers none and names `bridge doctor --url <address>` as the way to add them later (TBP-1348).

## [1.0.0-alpha.21] - 2026-12-18

### Fixed

- `bridge doctor` asks for a sign-in return (and a default return) only when the package's about.json lists one, respecting its `when`: a backend-only package such as bridge-nestjs is never asked for one, so an integration made from its guide gets a clean result. A return listed only `when` something applies is a note (TBP-1348).
- `bridge guide` takes a framework and a topic in either order (`bridge guide nestjs auth`, `bridge guide auth nestjs`, `bridge guide flags nestjs`), with the topic names Bridge's MCP `get_integration_guide` uses and the aliases `flags`, `teams`, `login`, `sdk-auth`; `--framework` and `--topic` work too. An unknown topic lists the valid ones, the framework's own from its about.json (TBP-1348).
- `bridge app setup` on SvelteKit 3 declares in src/env.ts only the settings bridge-svelte's about.json lists for the project's setup: a browser-only app gets no server secret. What runs on the server is found from the project's files (`+server`, `+page.server`, `+layout.server`, `hooks.server`), or given with `--server-code none|endpoints|rendering` (TBP-1348).
- `bridge key save` with an unknown option names the options it takes in the error itself (TBP-1348).

## [1.0.0-alpha.20] - 2026-12-17

### Changed

- `bridge doctor` reads an about.json `when` on a setting or address as one condition or a list of them (needed if any applies), as free text, and says it as "needed when: server endpoints or server rendering". A missing conditional setting or address is still a note, never an error (TBP-1348).

## [1.0.0-alpha.19] - 2026-12-17

### Changed

- about.json topics and `minVersion` keys written as guide file names are read as topics: `sdk-auth` is `auth`, `billing-prompt` is `billing`; a name the CLI does not know is kept, never refused (TBP-1348).
- `bridge doctor` no longer knows a `serverSessionReturn` address: no package uses it.

## [1.0.0-alpha.18] - 2026-12-17

### Changed

- **`bridge doctor` checks what the project's package reads, from the guides, not from a hand-written list (TBP-1348).** It finds the framework from the Bridge package in `package.json` (else from the settings the env files set), picks the version line as `bridge guide` does, and checks the settings in that line's `about.json`: each missing one says how to get it (the issuer, `bridge key code` for the app key, a secret to generate locally, a value from the dashboard), never asking for a key. An optional setting, one needed only for server-side rendering, or one kept in a source file is a note, never an error. A 0.x package is named as the error (`PLUGIN_ON_OLD_LINE`); 0.x settings left in a 1.x project are a warning (`OLD_PLUGIN_SETTINGS`). `--url <address>` fills the line's app addresses and names any the app has not registered; an address about.json marks with a `when` (such as Angular's server-rendering sign-in return) is a note naming the condition, never an error. `--framework` takes every guide framework. Without the network, the app's own checks still run and the answer says what was not checked. `APP_ID_MISMATCH`, `BASE_URL_MISMATCH` and the 0.x callback-variable checks are gone: no 1.x package reads those settings.
- `bridge flag init` takes its frameworks from the guides and installs the package of the project's line (`@<tag>`); its next steps no longer end with a check.

## [1.0.0-alpha.17] - 2026-12-17

### Changed

- **A framework guide is the one of the project's version line, as Bridge's MCP server picks it (TBP-1348).** `bridge guide <framework> [feature]`, `bridge guide flags|billing --framework <name>` and the journeys with `--framework` read the installed version of the framework's package (`node_modules`, else `package.json`; `--project <dir>`, or `--installed <version>`). Its major picks the line: `v1/<package folder>/` in the guides for 1.x, the frozen 0.x guides on the plugin's own `main` for 0.x (with a note saying what to install to use the new Bridge). With nothing installed, the line of the version npm's `alpha` tag points to. The line's `about.json` says which topics it has and the version a topic needs: an older installed package is told to upgrade first. `--json` adds `package`, `line`, `version` and, with nothing installed, `install`. `react`, `nextjs`, `angular` and `express` are read like every other framework: the hand-written list of frameworks with no 1.0 plugin, and its note, are gone. `bridge guide list` shows each framework's package, line, version and topics instead of `noPluginYet`.

### Removed

- **No after-the-fact checks in the journeys.** `bridge guide add-paid-plan`, `add-feature-flag` and `verify-setup` no longer list terminal and browser checks, the verify rule, the Heads up rule or the gate check; `add-login` tells the developer where to sign in instead of asking them to prove it. `bridge check gates` stays a command, in `--help`, for a developer who wants it; no guide points to it.

## [1.0.0-alpha.16] - 2026-12-17

### Added

- **`bridge key code [--name <name>]` and `bridge key save --code <code> [--file <path>] [--replace] [--dir <path>]`: an app key into the project without anyone seeing it.** `key code` asks Bridge for a one-time code (it works once, for 5 minutes, and needs a recent sign-in) and answers `{ code, expiresInSeconds, command, instruction }`, the same answer the MCP tool `create_integration_key_code` gives an assistant. `command` is the exact command to run in the project's root folder: `npx @nebulr-group/bridge-cli@<exact version> key save --code <code> --server <bridge>`. `key save` swaps the code for an app key, which Bridge makes only then, with what a working integration needs (Bridge decides; nothing app-wide or admin), and writes it as `BRIDGE_APP_KEY` into the framework's env file: `.env.local` for Next.js, `.env` for SvelteKit, NestJS and Express, or `--file`. The file is written readable only by its owner (0600) and added to `.gitignore` when git would not ignore it (the command says so). A file git tracks, a symlink, a file outside the project and a different key already in the file (without `--replace`) are refused before the code is spent, so the code still works. It prints only `saved`; the key is never in its output or its errors. A code used a second time is refused, and Bridge revokes the key the first use made. The key shows in the key list as saved by the CLI. Needs a Bridge server with the key code routes.

## [1.0.0-alpha.15] - 2026-12-10

### Changed

- **`bridge app setup` declares the issuer and `BRIDGE_APP_KEY` in `src/env.ts` on SvelteKit 3 (TBP-1288).** SvelteKit 3 reads an environment variable only once the app declares it, so without the declaration the server's app key read as empty and every token check was refused. On a SvelteKit 3 project (the installed `@sveltejs/kit`, else the range in `package.json`), setup writes `src/env.ts` (`src/env.js` without a `tsconfig.json`), or adds the missing names to the file's `defineEnvVars({ ... })`, keeping everything else: the issuer's variable as `{ public: true }` and the key as `{ schema: (value) => value }`, read when the app starts so a build needs no secret. A file without that call is left alone, and setup prints the lines to add. The key's value is never written; setup says to make one with `bridge key create` and keep it in the server's secrets. The result has `envDeclarations: { file, status, added }` on SvelteKit 3. SvelteKit 2 projects are unchanged.

## [1.0.0-alpha.14] - 2026-12-10

### Changed

- **The CLI's version comes with each call (TBP-1257).** Every call with the developer's token or an app key sends `Bridge-Client: bridge-cli/<version>`, and Bridge shows it on the app the command acts on. The separate report (`POST /v2/app-registry/apps/{appId}/packages-seen`, once per command) is gone, with its switch `BRIDGE_NO_PACKAGE_SEEN`: Bridge removed that route. Information only; Bridge never decides on it.
- **The MCP guide and `bridge check mcp`'s hint pass `appKey` to `bridgeMcpGuard`**, which auth-core now needs: the guard reads the app's revocation list with it (TBP-1257).

## [1.0.0-alpha.13] - 2026-12-09

### Added

- **`bridge app native-apps` and `bridge app native-apps files [--out <dir>]` (TBP-1247).** Lists the app's registered iPhone and Android apps and the passkey domain, and prints the apple-app-site-association and assetlinks.json files Bridge writes for them (or writes them under `<dir>/.well-known/`), so the apps can use the app's passkeys. With Bridge's SvelteKit plugin the files are served for you; otherwise host them over https with no redirect as application/json.

## [1.0.0-alpha.12] - 2026-12-08

### Added

- **`bridge auth providers set apple --bundle-id <id>` (TBP-860).** Lists the iPhone app bundle IDs that may use Apple's own sign-in sheet (repeatable, up to 10); given alone it changes only the bundle IDs and keeps the key.

## [1.0.0-alpha.11] - 2026-12-08

### Changed

- **Key and plan help name the privilege a server key needs (TBP-1211).** `bridge key create`, `bridge plan limit set` and the billing commands say that the server enforces limits with a key holding `billing.usage:write`, and point to `bridge guide billing`.
- **A plan, product, metric or tax key the app does not have is named (TBP-1206).** Instead of a bare `Not Found`, `bridge plan limit set enterprise seats=10` (and every other plan, product, metric and tax command) answers `No plan "enterprise" in this app. See its plans with: bridge plan list`. The code stays `not-found` and the status 404.

### Fixed

- **Plan limits keep their policy (TBP-1213).** `bridge plan limit set`, `plan create|update --limit` and `plan apply` sent limits without saying whether each is a hard stop or metered, so Billing took them as hard and refused them on a plan with a usage price for that metric. Now a limit the plan has keeps its policy, and a new one is hard unless metered is asked for: **`--metered`** or **`--hard`** on `plan limit set` (`--hard` switches a metered limit back), `"api.calls=10000 metered"` (or `hard`) in `--limit`, and `"policy"` in `plan apply`'s file. A hard limit on a metric the plan charges per unit is refused before anything is written, with the command that makes it metered.

## [1.0.0-alpha.10] - 2026-12-07

### Added

- **`bridge workspace deal get|set|remove`**: a workspace's deal, its own prices, discounts and limits, and whether it pays by invoice (TBP-846, TBP-838).
- **`bridge workspace billing-details get|set`** (`--name`, `--tax-id`, …) and **`bridge workspace invoices list|issued|paid`**: the buyer on the workspace's invoices and each billing period's invoice basis (TBP-1015).
- **`bridge billing product usage-price set|remove`**: an add-on's usage price, billed on its own metered line (TBP-819). `bridge plan limit set` refuses an empty value (TBP-276).
- **`bridge tenant create --plan <key> | --no-plan`** sends the plan the workspace starts on with its creation (TBP-844).
- **`bridge app traffic-limit set|clear|list`**, for Bridge's operators: an app's traffic limit per minute (TBP-86).
- **`bridge billing settings --free-per-person <n|none>`**: how many free plans or trials one person gets in the app (TBP-881).

## [1.0.0-alpha.9] - 2026-12-07

### Added

- **`bridge auth terms-line [on|off]`** switches sign-up's terms line ("By continuing you accept the Terms of Service and Privacy Policy", on by default) on or off; with no state it shows it. The answer says whether the line is shown at all: only with real Terms of Service and Privacy Policy links, which `bridge app update --terms-of-service <url> --privacy-policy <url>` sets, and it says so while one is missing or a placeholder. `bridge auth config` shows `termsLine`. Needs a Bridge server with the terms line.

### Fixed

- **`bridge guide` reads every guide live from one public place.** The guides now live on the `guides` branch of this repository (only guides, `v1/` for the 1.0 line), and every `bridge guide` command reads them from there, so a guide fix is live at once with no release (see Guides in the README). `bridge guide mcp-and-cli`, the masters, `orientation`, `mechanisms`, `fit-together`, `integration-success`, every decision guide, the coverage in `bridge guide list` and `bridge guide javascript` no longer say "unavailable" or "not written yet": the `v1` branches they were read from did not have them. Without the network the command says plainly that Bridge's guides could not be reached.

## [1.0.0-alpha.8] - 2026-11-30

### Added

- **The app's user fields.** `bridge auth user-fields list|add|set|remove`: the built-in fields (off, optional, required at sign-up) and the app's own; `bridge auth sign-in-with email|username`.
- **The app's sent emails.** `bridge email list` (what was sent and what happened, with filters) and `bridge email unblock <address>`.
- A command on an app tells Bridge the CLI's version, once, for the app's command center.

## [1.0.0-alpha.7] - 2026-11-30

### Added

- **Password rules.** `bridge auth password-policy` now sets the real password rules: `--preset basic|recommended|strict|compliance|custom`, and for custom `--min-length` (8 to 128), `--require-upper`, `--require-lower`, `--require-digit`, `--require-symbol`, `--block-email`, `--block-common` and `--block-app-name`. The answer shows the NIST badge, the common-password list's date and production's floor. `auth config` shows them too.
- **`bridge auth token-lifetime`** sets the token and session lifetimes (`--access-token-ttl`, `--refresh-token-ttl`, `--session-idle-ttl`).
- **Social providers.** `bridge auth providers set <google|linkedin|microsoft|github|facebook> --client-id --client-secret [--enable]` saves a provider's credentials and prints the exact return address to register. Microsoft takes `--who-can-sign-in any|work|personal|directory` (`--directory <id or domain>`) and `--secret-expires-at`. `auth providers list` and `auth methods list` show each provider's real state, and `auth methods enable|disable` switches a provider whose credentials are saved. It says "Microsoft", never "Azure AD".
- **A user's passkeys.** `bridge user passkeys list <email>` and `bridge user passkeys remove <email> <passkeyId>` (`--dry-run`, `--yes`), for the app's admins.
- **Sign-in with a short code.** `bridge auth login --device` on a machine without a browser (SSH, a container): it prints an address and a code such as `WDJB-MJHT`; open it on any other device, enter the code and approve on the dashboard (delete off unless ticked). The CLI polls until then (honouring Bridge's interval and `slow_down`), says when the sign-in was not approved or the code expired, and keeps the session as the browser sign-in does. `bridge auth login` suggests `--device` when no browser can be opened. Scripts and CI keep using an app key (`BRIDGE_APP_KEY`).
- **Assistants and CLI.** `bridge app tools` shows which AI assistants may connect to your app's MCP endpoints and whether your CLI may sign in with a short code; `bridge app tools set --any-assistant on|off --assistant <id>... --short-code on|off` changes them (switching short codes on warns about device code phishing). `bridge app mcp list|add|remove <url>` keeps the extra MCP endpoints on other domains. An older Bridge says it has no such settings.
- **A user's connected tools.** `bridge user connections <email|id>`, `bridge user disconnect <email|id> [<id>|--all]` and `bridge user sign-out-everywhere <email|id>` (`--dry-run`, `--yes`), for the app's admins. `users` is the same group.
- **`bridge check mcp`** lists an MCP endpoint over HTTP (the MCP SDK's HTTP transports, a `/mcp` route) that has no Bridge guard in MCP mode (`bridgeMcpGuard`, `bridgeMcpMiddleware` or `mode: 'mcp'`), and exits 1 while one is left.
- **`bridge guide mcp-and-cli`**: protect your MCP endpoint and add sign-in to your own CLI with auth-core.
- **The CLI says when a newer version is out, and `bridge update` updates it.** At most once a day, the CLI asks npm in the background which version is newest on your line (`alpha` for an alpha, `latest` for a stable version) and, when it is newer, says so on stderr after the command: `A newer Bridge CLI is out: 1.0.0-alpha.7 (you have 1.0.0-alpha.6). Run: bridge update`. stdout and the exit code stay the command's; a slow or unreachable registry prints nothing and delays nothing. `BRIDGE_NO_UPDATE_NOTICE=true` switches it off. `bridge update` runs the package manager that installed the CLI globally (npm, pnpm, yarn or bun) on the same line, after asking; without a terminal it prints the command, or runs it with `--yes`. Through npx or as a project dependency it prints the command to run.

### Changed

- **`auth password-policy --access-token-ttl/--refresh-token-ttl` moved** to `bridge auth token-lifetime`. For one release `password-policy` still takes them, sets them and says they moved.
- **`bridge guide` teaches the 1.0 plugins.** It reads the guides of the 1.0 line (each repository's `v1` branch) and never falls back to the 0.x text: the shared guides (`bridge guide`, `flags`, `billing`, `mechanisms`, `orientation`, `fit-together`, `integration-success`, `decision <domain>`) are written for CLI 1.0 commands and the 1.0 plugins, and `bridge guide svelte` and `bridge guide nestjs` read those plugins' 1.0 guides. `bridge guide javascript` (and `javascript server`) is auth-core, for any other JavaScript app. React, Next.js, Angular and Express have no 1.0 plugin yet: their guide commands say so plainly instead of printing a 0.x guide. `BRIDGE_GUIDES_BASE_URL` reads the guides from another place laid out the same way (unset: GitHub, as before).
- **The paid-plan and flag journeys split their checks** into terminal checks any assistant can run and browser checks, which go to the developer as a numbered list when the assistant has no browser, with a "Heads up: not verified in a browser" line instead of the success banner.

## [1.0.0-alpha.6] - Unreleased

### Changed

- **Bridge's built-in privileges are named `resource:action`**, as every other privilege is: `users:read`, `users:write`, `users:delete`, `workspace:read`, `workspace:write`, `workspace:delete`, `roles:delete`, `flags:delete`, `app:delete`, `keys:write`, `branding:delete`, `communication:delete`, `phone-numbers:write`, and `app:use` for signed in (they were `USER_READ`, `TENANT_WRITE`, `AUTHENTICATED` and so on). The examples, `flag create --when` help and `check gates` advice use the new names. A `--privilege`, `--privileges` or `--when` naming one the old way needs the new name once your Bridge server has them.

## [1.0.0-alpha.5] - Unreleased

### Added

- **A line before every command says which server and app it acts on.** `bridge: acting on app Demo (<id>) · https://api.example.com · app from --app, server from BRIDGE_SERVER` goes to stderr, so stdout stays the result alone and a write never lands on another app unannounced. `BRIDGE_NO_BANNER=true` silences it.
- **The 0.x commands that returned:** `tenant` (list, get, create, update, set-plan, delete), `user` (list, get, invite, update, remove), `token` (list, create, revoke), `role set-default`, `branding get|update`, `event list`, `auth methods list|enable|disable`, `auth config`, `auth password-policy`, `flag toggle`, `flag schedule set|clear|list`, `flag export`, `flag import`, `setup communication`, `setup status`, `info app|auth-config|flags|plans|roles`, `doctor` (also `diagnose`: checks a project's env files against the app), `event auth-attempts`, `flag eval` (worked out on your machine from the flag's rule and the app's segments; `regex` uses the JavaScript engine), `flag init` and `guide` (read from Bridge's public repositories, so it needs the network). Each acts on the version 2 routes; `tenant`, `user` and `token` are the 0.x forms of `workspace`, `member` and `key`.
- **Login security.** `user suspend|resume|suspension` (suspend across the app with a reason; read who, when and why), `domain list|block|unblock` (the app's blocked email domains, with how many people are on a domain before it is blocked and `--suspend-existing`; `--workspace <id>` for one workspace's own list), `workspace limit [number|none]` (workspaces one person can create), `auth sign-up-protection [off|watch|block]`, `auth flagged-sign-ups`, `auth leaked-passwords [warn|refuse]` and `auth admin-notices [on|off]`. Each without a value shows the setting. Acts with your sign-in.
- **"Your app" and the mode.** `bridge app main` shows the main address and moves it (a move to another domain says how many passkeys stop working and needs `--confirm-passkeys`), `bridge app sign-in` shows and sets where users sign in and the paths under Advanced, `bridge app mode` shows development or production with the rules production keeps on (the password rule reads "Checked when users sign in" when Bridge cannot say) and switches it with `--yes`, with the number of users who must choose a new password. `bridge app create` takes `--mode` and `--main`.
- **`--dry-run` on deletes.** `flag delete`, `plan delete`, `tenant delete`, `user remove` and `token revoke` say what they would do and change nothing. A delete without `--dry-run` needs `--yes`.

### Changed

- **Without `--server`, `--issuer`, `BRIDGE_SERVER` or `BRIDGE_ISSUER`, and before any sign-in is saved, the CLI goes to `https://api.thebridge.dev`, as 0.x did.** Every command prints the server it reached, and a password goes only to the issuer that server names on its own address.
- **`plan create` and `invite send` ask what is yours to decide.** Without a price and a trial (`--price "<amount> <CURRENCY>/<interval>"` with `--trial-days <n>` or `--no-trial`; a free plan needs no trial answer), `plan create` stops with `DECISION_NEEDED` and the questions in `fields`, and creates nothing. `invite send` and `user invite` do the same without `--role`.

## [1.0.0-alpha.4] - Unreleased

### Changed

- **Change from 0.6: `bridge auth login --password` no longer signs in with delete rights.** The session can do what you may do, except delete: a delete command is refused with a 403 from Bridge. Add `--allow-delete` to allow deletes, up to what you hold yourself (Bridge never gives more than your own rights). The CLI now always tells Bridge which it wants (`delete: false` by default). Browser sign-in already works this way: you tick delete on the approval page, and `--allow-delete` is refused there. Scripts that sign in with `--password` and then delete things need `--allow-delete` added.
- **Roles, privileges, workspaces, members, invites and the pasted Stripe key run with your sign-in.** They call the same routes the dashboard uses (`/apps/{appId}/…`), so Bridge checks what you may do, as it does for the dashboard. The CLI no longer makes a one-day app key for them. `bridge invite send --workspace` emails the person an invite they accept, as the dashboard does; `--first-name` and `--last-name` go on the invite, and `--role OWNER` is allowed with a recent sign-in. With `BRIDGE_APP_KEY` set (CI), these commands run as your app's own server with that key, as before, and the CLI makes no key.

## [1.0.0-alpha.3] - Unreleased

### Changed

- **Browser sign-in through the dashboard.** The sign-in page your issuer publishes for the CLI may be on another address than the issuer: on The Bridge it is the dashboard. When you are already signed in there in that browser, you only approve the CLI; otherwise you sign in first, then approve. The CLI says so when it opens the page. Nothing else changes: the CLI still starts a sign-in request for its loopback with PKCE, and the code still goes only to `127.0.0.1`.

## [1.0.0-alpha.2] - 2026-11-15

### Added

- **`--server <address>`** (`BRIDGE_SERVER`). Give Bridge's address, such as `https://api.example.com`, instead of the issuer: the CLI reads the sign-in issuer from the server's published resource metadata, and only takes one on the server's own address. It is saved at sign-in, as the issuer.
- **`bridge app setup`.** Hooks up your project to the chosen app: writes its issuer into `.env` as `PUBLIC_BRIDGE_ISSUER`, on the Bridge you signed in to, and adds your development address as a browser origin and its `/auth` page as the email-links address. `--url`, `--auth-path`, `--dotenv` and `--var` change them.

### Changed

- **Browser sign-in starts a sign-in request.** `bridge auth login` asks Bridge to hold its loopback address, its PKCE challenge and its `state`, then opens Bridge's sign-in page with only the request's id. The code goes only to the CLI's loopback, and the CLI presents the same address when it trades the code, so Bridge binds the code to it. The page can now sign you in by any method it offers, and you can create your account there. Bridge versions that do not offer sign-in requests get "not offered"; sign in with `--password` there.

### Removed

- **`--sign-in-page` and `BRIDGE_SIGN_IN_PAGE`.** The CLI opens only the page the issuer publishes.

## [1.0.0-alpha.1] - 2026-11-09

### Added

- **`bridge invite send` · `list` · `revoke`.** Invites by email into your own workspace on Bridge, with your sign-in. With `--workspace <id>`, into one of your app's workspaces, with an app key (`BRIDGE_APP_KEY`, or a short-lived key the CLI makes and revokes). Bridge emails the link; sending again sends a new link and stops the old one. When your app has no email-links address, the error says how to add one.

## [1.0.0-alpha.0] - 2026-11-07

The first alpha of 1.0, for version 2 of Bridge's API. Install it with `npm install -g @nebulr-group/bridge-cli@alpha`; `latest` stays on 0.x.

### Added

- **Sign-in to your issuer.** `bridge auth login` opens Bridge's sign-in page and comes back to the CLI on `127.0.0.1`, with PKCE. `bridge auth login --password` signs in in the terminal, with the workspace step, for machines with no browser. The issuer is the one address the CLI needs; every endpoint comes from its metadata.
- **Sessions kept safely.** In the OS keychain when there is one, else in a file only you can read (0600). Renewed as you go, with a new refresh token each time. `bridge auth logout` ends the session at Bridge.
- **App setup on version 2:** apps and their addresses (`bridge app address`), app keys (`bridge key`), plans with prices, trials, usage prices, features and limits (`bridge plan`), products, metrics, taxes and billing settings, Stripe in test mode by a pasted key (`bridge stripe connect`), feature flags and their rules (`bridge flag`, `bridge flag rule`), roles, privileges, workspaces and members.

### Changed

- Every command calls a pinned version 2 endpoint. Results are JSON on stdout, errors JSON on stderr, as before.
- `bridge check gates` is unchanged.

### Removed

- The 0.x commands that have no version 2 endpoint yet: `guide`, `flag init`, `integration`, `setup`, `event`, `info`, `ops`, `branding`, `tenant` (except `workspace list`), `auth use`, `auth methods`, `auth config`. Stored 0.x logins are not read; sign in again.

## [0.6.6] - 2026-10-14

### Changed

- **Theming guidance for the Svelte pages.** `bridge guide` now explains how Bridge's sign-in and subscription pages match an app. They inherit its font, text size and text colour. A few `--bridge-*` variables, now including heading, button and label weights and a button shadow, cover the rest. Any plain CSS the app writes wins over Bridge's styles. The variable list in `bridge guide mechanisms` is brought up to date.

## [0.6.5] - 2026-10-14

### Added

- **Remove a plan.** `bridge plan delete --key <key>` deletes a plan no workspace is on. If workspaces are on it, nothing is deleted and you are told how many and what to do instead: archive the plan, or move or delete those workspaces first. `--dry-run` shows whether the delete would go through and which workspaces are on the plan. Deleting needs `bridge auth login --admin`.
- **Archive a plan.** `bridge plan archive --key <key>` stops selling a plan without disturbing the workspaces on it: they keep it and keep being billed, and nobody new can choose it. `--undo` brings it back.
- **Move a workspace to another plan.** `bridge tenant set-plan --name <name> --plan <key>` does what the plan picker on a workspace in the dashboard does, including moving a paid Stripe subscription to the new plan's price. `--interval` and `--currency` choose one of the plan's prices.

## [0.6.2] - 2026-10-01

### Added

- **`bridge auth methods`.** One command now lists every login method your app offers (password, magic link, passkeys, two-factor and each social provider) with whether it is on, and `bridge auth methods enable <method>` / `disable <method>` switches any one of them. Switching a social provider off keeps its credentials, so you can switch it back on without setting it up again; the last remaining login method cannot be switched off, and enabling a provider that has no credentials yet tells you where to add them.

## [0.6.1] - 2026-09-30

### Added

- **Sign-in guides for React, Next.js and Angular.** `bridge guide <framework> sdk-auth` now serves a sign-in guide for React, Next.js and Angular, and the guide list shows it for each of them. Previously only Svelte had one. The Express guide now describes the current Express package.

### Changed

- **Auth core 0.8.** The CLI now runs on `@nebulr-group/bridge-auth-core` 0.8, the version the Bridge framework packages require.

## [0.6.0] - 2026-09-30

### Added

- **One login for the whole workspace.** `bridge auth login` now approves access to every app in your workspace in the browser, the same way the MCP connection does. `bridge app list`, `bridge app use` and `bridge app create` list, switch and create apps without logging in again, and `--app` runs a single command against another app. A single-app login is still available for CI.
- **Check that login really works.** `bridge diagnose` compares your project's settings with the real app and says what to fix. `bridge setup status` lists what is configured and what is still missing before going live. `bridge test-user` creates a test user in a workspace marked as a test and proves a real sign-in, and `bridge event auth-attempts` shows why a person's recent sign-ins failed.
- **Callback addresses one at a time.** `bridge app redirect-uris list|add|remove` changes a single login callback address. Adding one no longer risks dropping the others.
- **Delete previews.** Delete commands take `--dry-run` and show what would be removed, such as a workspace's members and login accounts, without deleting anything.
- **A whole plan in one command.** `bridge plan apply` sets up or reshapes a plan's prices, trial and limits from one file.
- **Plan features.** `bridge plan feature list|add|remove`, and `--features` on `bridge plan create`, keep a plain list of what each plan includes. Flag rules can point at that list.
- **Limits on things that exist.** Plan limits take `--kind counter|gauge`. A gauge is a number your app keeps current, such as open tickets, and it does not reset each billing period. Seats can be a limit that Bridge counts from the workspace's members, pending invites included. The metrics your plans limit can be listed with their kind.
- **Default role.** `bridge role set-default`, and `--is-default` on `bridge role update`, choose which role new members get.
- **Guides for every decision.** `bridge guide orientation` gives a short map of what Bridge does. `bridge guide decision <area>` covers login, teams, roles, payments, feature control, look and feel, and going live. `bridge guide mechanisms` explains how limits, upgrades and customization work. The seven journeys, such as `add-login` and `go-live`, open by name.
- **Find direct access checks.** `bridge check gates` lists every place in your project that checks a role, privilege or plan directly and names the feature flag to use instead. It exits with an error while any remain.

### Changed

- **Flag warnings.** Flag output now warns when a flag that is switched on still returns an off value. It also warns when a rule names a plan or role that does not exist, including a plan named by its display name instead of its key.
- **Cleaner lists.** Workspace, plan and role lists no longer include internal payment references or tracking fields, and each role names its permissions by key.
- **Breaking: product decisions are asked, not defaulted.** Creating a plan without deciding its price or trial now stops and names the options to pass, instead of picking a value. Scripts that relied on the old defaults need to pass these values explicitly.
- **Guides follow one rule.** Every guide now teaches that each gate in app code is a feature flag whose rule gives the reason. The billing guide asks whether you want a welcome page instead of creating one.

### Fixed

- **Environment address.** `bridge flag init` writes the address of the environment you are signed in to. Previously it always wrote the production address.
- **References that led nowhere.** Every command and guide the CLI points to now exists. The message after an integration names the billing guide instead of a missing one, the guide list shows each framework's real guides, and reading the start guide no longer forces a login.
- **Flags config kept.** Running `bridge flag init` again no longer overwrites an existing flags config file. The NestJS snippet it prints puts the app id in the right field.
