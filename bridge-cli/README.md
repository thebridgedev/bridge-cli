<p align="center">
  <a href="https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-cli"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thebridgedev/bridge-cli/main/.github/assets/banner.png"><img src="https://raw.githubusercontent.com/thebridgedev/bridge-cli/main/.github/assets/banner-light.png" alt="The Bridge CLI" width="100%"></picture></a>
</p>

# The Bridge CLI 1.0 (alpha)

`@nebulr-group/bridge-cli` sets up your app on Bridge from the terminal. You sign in, then create your app and its addresses, its keys, plans with prices and trials, Stripe in test mode, and the feature flags your code gates on. It works the same for you and for a coding agent: every result is JSON.

> **This is the 1.0 alpha.** It talks to version 2 of Bridge's API only. For the Bridge you use today, stay on 0.x: `npm install -g @nebulr-group/bridge-cli` installs it (`latest`).

## Install

```bash
npm install -g @nebulr-group/bridge-cli@alpha
# or, without installing
npx @nebulr-group/bridge-cli@alpha --help
```

It needs Node.js 20 or later.

## Sign in

The CLI needs one address: your **Bridge server**. It reads the sign-in issuer from the server, and every other endpoint from the issuer's published metadata. Give it once; it is saved for the commands that follow.

```bash
bridge auth login --server https://<your Bridge>
```

(`--issuer https://<your Bridge>/identity-access/apps/<app id>` gives the issuer itself instead.)

This opens your Bridge's sign-in page for the CLI in your browser: the page your issuer publishes (on The Bridge, the dashboard), and the CLI says its address before it opens it. If you are already signed in there in that browser, you only approve the CLI; otherwise you sign in by any method the page offers, or create your account, then approve. The browser comes back to the CLI on `127.0.0.1`. The CLI first asks Bridge to hold a sign-in request for it, with its loopback address and a PKCE challenge, so the code goes only to that address and only this process can trade it: a code that leaks is no use to anyone else. If the browser cannot be opened, the CLI prints the address to open.

On a machine without a browser (SSH, a container, a server), sign in with a short code:

```bash
bridge auth login --device
# Open https://<dashboard>/connect/device/ and enter WDJB-MJHT. The code expires in 10 minutes.
```

Open the address on any other device (your laptop, your phone), sign in to the dashboard if you are not, enter the code and approve: the same approval as in the browser, with delete off unless you tick it. Only approve a code you started yourself. The CLI waits and is signed in as soon as you approve; a denied or expired code stops it with a message. When no browser can be opened, `bridge auth login` suggests `--device` where your Bridge offers it.

Scripts and CI do not sign in as a person: set `BRIDGE_APP_KEY` to one of your app's keys (see below).

You can also sign in in the terminal with your password:

```bash
bridge auth login --password --email you@example.com          # asks for the password, without echo
echo "$PASSWORD" | bridge auth login --password --email you@example.com --password-stdin
```

If you belong to several workspaces, the CLI asks which one, or takes `--workspace <id>`.

A terminal sign-in holds no delete rights unless you ask: the session can create and change things, but a delete (`bridge role delete`, `bridge flag delete`, and the like) is refused with a 403. Add `--allow-delete` to allow deletes, still only up to what you hold yourself. This is the same default as the browser sign-in, where you tick delete on the approval page.

```bash
bridge auth whoami              # who you are, which workspace, which app commands act on
bridge auth workspace           # your workspaces
bridge auth workspace <id>      # switch to one
bridge auth logout              # ends the session at Bridge and removes it from this machine
```

**Where the session is kept.** In your operating system's keychain (the macOS keychain, or the Secret Service keyring on Linux) when there is one, else in `~/.config/bridge/v1/sessions.json`, readable only by you (mode 0600). Set `BRIDGE_TOKEN_STORE=file` to use the file. The CLI renews the session as it goes; each renewal replaces the refresh token, and the old one stops working.

## Hook up your project

In your project's folder, after `bridge app use <id>` (or `bridge app create`):

```bash
bridge app setup --url http://localhost:5173
```

This writes the app's issuer into `.env` under the name your Bridge package reads (`PUBLIC_BRIDGE_ISSUER` for `@nebulr-group/bridge-svelte`, `BRIDGE_ISSUER` for NestJS and Express), on the Bridge you signed in to, and registers exactly the app addresses the package's guide (its about.json) lists, filled in from `--url`: for bridge-svelte the browser origin, `/auth/callback` as the default sign-in return and `/auth` as the page email links land on; for a backend-only package such as NestJS or Express, none. An address the guide lists only for server rendering is registered only with `--server-code rendering`. Addresses are never guessed: without `--url`, or when no Bridge package is found in the project (`--framework` names one), none are registered, and `bridge doctor --url <address>` names them later. `--auth-path`, `--dotenv` and `--var` change the email-links page, the file and the variable. Running it again changes nothing.

On **SvelteKit 3**, which reads an environment variable only once the app declares it, setup also declares in `src/env.ts` the settings bridge-svelte reads for your setup (it makes the file, or adds the names to its `defineEnvVars({ ... })`): the issuer always, and server secrets such as the app key only when the app has server code (`+server`, `+page.server`, `+layout.server` or `hooks.server` files, or `--server-code endpoints|rendering`). With server code:

```ts
PUBLIC_BRIDGE_ISSUER: { public: true },
BRIDGE_APP_KEY: { schema: (value) => value }, // read when the app starts, so a build needs no secret
```

Without that declaration the key reads as empty even when it is set, and `@nebulr-group/bridge-svelte`'s server refuses to start. Setup never makes the key itself: `bridge key create --name <name>` makes one and writes it to `.env` as `BRIDGE_APP_KEY`. SvelteKit 2 reads `.env` as it is and needs no declaration.

## Set up an app

```bash
# 1. Create the app. Commands act on it from now on (`bridge app use <id>` switches).
#    In the project's folder: the addresses come from its Bridge package's guide, filled in from --url (none for NestJS or Express).
bridge app create --name "My App" --url http://localhost:5173

# 2. Add your production addresses next to the development ones.
bridge app address add https://myapp.com/auth/callback --use sign-in-return
bridge app address add https://myapp.com --use browser-origin
bridge app address list

# 3. A key for your server, written to .env as BRIDGE_APP_KEY (.env.local for Next.js), never printed.
#    For a key that goes straight into a secrets store: --no-file shows it once instead.
#    A SvelteKit app that builds its pages on the server (SSR on) also gets BRIDGE_SESSION_SECRET when .env has none (--session: any project; --no-session: none).
bridge key create --name "API server"

# 4. Plans: prices, a trial, a per-unit usage price, features and limits.
bridge metric set exports --kind counter --name "Exports"
bridge plan create pro --name Pro \
  --price "19 EUR/month" --price "190 EUR/year" \
  --usage-price "exports 0.05 EUR/month included 100" \
  --trial-days 14 \
  --feature analytics --limit seats=10

# 5. Take payments: connect Stripe in test mode with your test secret key (asked for without echo).
bridge stripe connect

# 6. Flags: every gate in your code is a flag, and its rule says who gets it.
bridge flag create analytics --when "bridge:billing.entitlement.analytics eq true"
bridge flag create team-admin --when "privileges contains users:write"
```

## Commands

| Command | What it does |
|---|---|
| `auth login` · `logout` · `whoami` · `workspace` | Sign in and out (`--device` with a short code on a machine without a browser), see who you are, switch workspace |
| `app setup` | Hook up your project: the app's issuer into `.env` under the name its package reads, on SvelteKit 3 the settings for your setup declared in `src/env.ts` (`BRIDGE_APP_KEY` only with server code), and with `--url` exactly the app addresses the package's guide lists (none for NestJS or Express) |
| `app list` · `create` · `use` · `get` · `update` · `delete` | Your apps; `update` sets the name, logo, website, privacy policy and terms |
| `app address list` · `add` · `remove` | Sign-in returns, email links, browser origins, sign-out and checkout returns |
| `app default-return <url>` | The sign-in return used when a sign-in names none |
| `app main [origin]` | Show the main address (its domain is where passkeys belong), or move it; a move to another domain shows how many passkeys stop working and needs `--confirm-passkeys` |
| `app native-apps` | The app's registered iPhone and Android apps and the passkey domain. `app native-apps files [--out <dir>]` prints the apple-app-site-association and assetlinks.json files that let them use the app's passkeys (or writes them under `<dir>/.well-known/`). With Bridge's SvelteKit plugin these are served for you; otherwise host them over https with no redirect as application/json |
| `app sign-in` | Where users sign in (`--location app\|hosted`) and the paths under Advanced (`--path`, `--return-path`, `--email-links`) |
| `app mode [development\|production]` | Show the mode and what production keeps on, or switch it (`--yes` confirms; production needs its rules to hold) |
| `app traffic-limit set <appId> <perMinute>` · `clear <appId>` · `list --workspace <id>` | Bridge's operators only: an app's own traffic limit in requests per minute for the whole app, instead of its plan's (the usage cap `requests.per_minute` on the Bridge plan of the workspace that owns the app, else 2,000). Anyone else is told it is for Bridge's operators |
| `key list` · `create` · `revoke` | App keys, for your server |
| `key code` · `key save --code <code>` | A one-time code (5 minutes, works once) and the command that swaps it for an app key and writes it into the project's env file as `BRIDGE_APP_KEY` (`.env.local` for Next.js, `.env` otherwise; 0600; added to `.gitignore`; a file git tracks is refused; `--replace` to replace a different key). It prints only `saved`, never the key: what an AI assistant runs |
| `plan list` · `get` · `create` · `update` · `apply` · `archive` · `delete` | Plans as one document; `apply <file>` creates or replaces one from JSON |
| `plan price` · `usage-price` · `feature` · `limit` (`set`/`add`, `remove`) | Change one entry of a plan |
| `product` · `metric` · `tax` · `billing settings` | Add-ons, what you count, tax rates, billing settings |
| `stripe status` · `connect` · `disconnect` | Stripe, in test mode by your pasted test key |
| `flag list` · `get` · `create` · `update` · `on` · `off` · `restore` · `delete` | Feature flags |
| `flag rule show` · `add` · `set` · `clear` | A flag's rule: ordered branches of conditions, the first match wins |
| `role` · `privilege` · `workspace list` · `member` | Roles, privileges, your customers' workspaces and their members |
| `invite send` · `list` · `revoke` | Invites by email: into your own workspace, or with `--workspace` into one of your app's |
| `branding get` · `update` | The look of the hosted sign-in page: scheme, colours, radius, font |
| `auth methods list` · `enable` · `disable` · `auth config` · `auth password-policy` · `auth token-lifetime` | Sign-in methods (social providers too), the password rules (presets, or custom rules never below 8 characters) and the token lifetimes |
| `user suspend` · `resume` · `suspension` · `domain list` · `block` · `unblock` · `workspace limit` · `auth sign-up-protection` · `flagged-sign-ups` · `sign-up-counts` · `leaked-passwords` · `admin-notices` | Login security: suspend with a reason, blocked email domains, workspaces one person can create, sign-up protection and sign-up numbers, leaked passwords. `app update --support-contact` sets where a suspended person turns for help |
| `auth providers list` · `set <provider>` | Social providers (Google, LinkedIn, Microsoft, GitHub, Facebook): save the client ID and secret, see the return address to register; for Microsoft, who can sign in and the secret's expiry |
| `user passkeys list <email>` · `remove <email> <id>` | A user's passkeys, for the app's admins: remove a lost device's (`--dry-run`, `--yes`) |
| `app tools` · `app tools set --any-assistant on\|off --assistant <id>... --short-code on\|off` | Assistants and CLI: which AI assistants may connect to your MCP endpoints (any, by default) and sign-in with a short code (off by default). Browser sign-in for your CLI and MCP sign-in are always on |
| `app mcp list` · `add <url>` · `remove <url>` | Extra MCP endpoints on other domains; those on your app's own addresses need nothing |
| `user connections <email\|id>` · `user disconnect <email\|id> [<id>\|--all]` · `user sign-out-everywhere <email\|id>` | A user's connected tools (your CLI, AI assistants), for the app's admins: disconnect one or all, or end every session (`--dry-run`, `--yes`). Also `users` |
| `auth terms-line [on\|off]` | Sign-up's terms line, "By continuing you accept the Terms of Service and Privacy Policy": on (the default) or off, and whether the links it needs are set |
| `event list` | The app's event log, newest first |
| `tenant` · `user` · `token` | The 0.x forms of `workspace`, `member` and `key`, with `--dry-run` on deletes |
| `flag toggle` · `schedule set` · `schedule clear` · `export` · `import` | A flag's state at a time, and flags as code |
| `setup communication` · `setup status` · `info app` · `info flags` | The email sender; the readiness checklist; read the app's configuration |
| `doctor` · `event auth-attempts` · `flag eval` · `flag init` | Check a project against the app; one person's sign-ins; what a flag gives someone; set a project up for flags |
| `guide` | The integration guides, read live from Bridge's public guides (see Guides) |
| `check gates` | Lists every direct plan or plan-feature check in your project, with the flag to use instead (reading the role or privileges is fine) |
| `check mcp` | Lists an MCP endpoint in your project that has no Bridge guard in MCP mode |
| `update` | Updates the CLI on the line you use (alpha or stable) with the package manager that installed it; through npx or as a project dependency it prints the command to run. Without a terminal it prints the command, or runs it with `--yes` |

`bridge <command> --help` has every option.

### Prices

Write prices the way you say them: `"19.99 EUR/month"`, `"190 EUR/year"`, or `"49 EUR"` for a one-time product. A usage price is a price per unit on top of a plan's price: `"api.calls 0.002 EUR/month included 10000"` charges 0.002 EUR per call above 10,000 a month. Limits are `metric=n` or `metric=unlimited`.

### Flag rules

`--when "<attribute> <operator> <value>"` writes a one-branch rule; repeat `--when` to require every condition. The operators are `eq`, `neq`, `contains`, `not_contains`, `in`, `not_in`, `gt`, `lt`, `between`, `regex`, `exists` and `not_exists`. `flag rule add` adds a branch, `--rollout 25` gives it to a share of the people it matches, and `--rule`/`--rule-file` take a whole rule as JSON.

### Invites

`bridge invite send ann@example.com --role ADMIN` emails Ann an invite to your own workspace on Bridge, the one you signed in to. Sending again to the same address sends a new link, and the old one stops working; an invite lasts 30 days. `bridge invite list` shows the open ones and `bridge invite revoke <id>` stops a link working. `--first-name` and `--last-name` go on the invite and are used when the person accepts and has no name yet. `--role OWNER` needs a recent sign-in; Bridge says so when yours is older.

Add `--workspace <id>` to invite into one of your app's workspaces instead (`bridge workspace list` shows them). That runs with your sign-in, like the commands below. Bridge emails the link to your app's email-links address, so add one first: `bridge app address add https://app.example.com/auth --use email-links`.

### Roles, members and the pasted Stripe key

These commands run with your sign-in, on the same routes the dashboard uses, so Bridge checks what you may do. Inviting a person emails them, and they join when they accept. Pasting a Stripe key needs a recent sign-in; if yours is older, the CLI says so. The CLI never makes an app key for a command. In CI, set `BRIDGE_APP_KEY` to one of your app's keys and these commands run as your app's own server with that key, with no sign-in.

## Guides

`bridge guide` prints the integration guides that you and your coding agent follow: `bridge guide list` shows them all, and `bridge guide mcp-and-cli` is the one for protecting your app's own MCP endpoint and signing people in to your own CLI. They live in one public place, the [`guides` branch](https://github.com/thebridgedev/bridge-cli/tree/guides) of this repository (only guides, one folder per major version: `v1/`), and every command reads them live from there, as Bridge's MCP server does. A framework guide is the one for the version of the package your project has installed (read from its `package.json`; with nothing installed, the version npm's `alpha` tag points to), so a 0.x project and a 1.x project each get their own. They need the network, as Bridge itself does; offline, the command says that the guides could not be reached.

**Publishing a guide fix** is one small step: commit the fix to the `guides` branch and push it. It is live at once for the CLI and the MCP server (the MCP server keeps a guide for up to 5 minutes). No package is published and nothing is deployed. Add or rename a file only together with the CLI and MCP server code that names it, and update `v1/prompts/guide-coverage.json` when a framework guide is added or removed.

## Output

Results are JSON on stdout: `{ "success": true, "data": … }`. Errors are JSON on stderr: `{ "success": false, "error": { "code", "message", "hint" } }`. Messages meant for you go to stderr as plain text.

Exit codes: `0` done, `1` refused or failed, `2` Bridge could not be reached or could not answer, `3` the CLI is not set up (no issuer, not signed in, a wrong setting).

## Settings

| Variable | Flag | What it is |
|---|---|---|
| `BRIDGE_SERVER` | `--server` | Your Bridge server's address; the CLI reads the issuer from it. Saved at sign-in, as the issuer. Without any of these, and before a sign-in is saved, `https://api.thebridge.dev` |
| `BRIDGE_ISSUER` | `--issuer` | Your issuer, instead of the server. Wins over the server. Saved at sign-in |
| `BRIDGE_APP` | `--app` | The app commands act on. Default: the one chosen with `bridge app use` |
| `BRIDGE_APP_KEY` | | An app key of your app: roles, privileges, workspaces, members, invites and the Stripe key then run as your app's server with it, instead of with your sign-in |
| `BRIDGE_TOKEN_STORE` | | `file` to keep the session in the 0600 file, `keychain` to require the keychain |
| `BRIDGE_CONFIG_DIR` | | Where settings are kept. Default `~/.config/bridge/v1` |
| `BRIDGE_NO_BANNER` | | `true` hides the line before each command that names the server and app |
| `BRIDGE_NO_UPDATE_NOTICE` | | `true` hides the notice that a newer CLI is out. Otherwise the CLI asks npm at most once a day, in the background, and says so on stderr after the command when a newer version is out on your line: `alpha` for an alpha, `latest` for a stable version |

## Security

- The issuer and every endpoint must be `https`; plain `http` only on `localhost`, `127.0.0.1` and `[::1]`, for local development.
- The CLI never follows a redirect, so your token goes only to the addresses your issuer lists.
- The issuer read from a server must be on that server's own address.
- Browser sign-in opens only the sign-in page the issuer publishes, with only a sign-in request's id in its address. Bridge holds the request: the CLI's loopback return, its PKCE challenge and its `state`. The code made on it goes only to that return, lives a minute, is used once, and is traded only with the CLI's verifier and the same return.
- The browser is opened with no shell: the address is one argument to `open`, `xdg-open`, or `rundll32 url.dll,FileProtocolHandler` on Windows.
- Browser sign-in listens on `127.0.0.1` only, on a port the system picks, checks the `state` it sent, requires the issuer to name itself on the callback (`iss`, RFC 9207), and uses PKCE (S256).
- The session and settings files are written with no symlink followed: to a new 0600 file in a 0700 directory you own, then renamed into place.
- The CLI never makes an app key behind your back: `bridge key create` makes one and writes it into the project's env file without printing it (`--no-file` shows it once instead); `bridge key save` swaps a one-time code someone signed in asked for (`bridge key code`, or the MCP) for a key and writes it into the project's env file without printing it. No other command makes one.
- Passwords and Stripe keys are read without echo or from stdin, never from arguments, and never kept.

## Use it from code

Every command is a plain function over one client, exported from the package:

```ts
import { BridgeClient, Sessions, FileStore, discover, plans } from '@nebulr-group/bridge-cli';
```

## License

MIT
