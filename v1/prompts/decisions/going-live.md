# Going live — decision guide

Everything between "it works on my machine" and real users signing up and paying. Bridge keeps a readiness checklist for each app; this guide is how to work through it with the developer.

> How roles, plans, limits and flags fit together: `bridge guide fit-together` (MCP: resource `bridge://guides/fit-together`). Other decision guides: `bridge guide decision <name>` (MCP: resource `bridge://guides/decisions/<name>`). How the pieces work underneath: `bridge guide mechanisms`.

## Start from the checklist

`get_setup_status` / `bridge setup status` lists every item (the app's addresses, sign-in methods, the email sender, Stripe, plans, the first real sign-in) as configured, missing or needing attention, each with its next step. Its `productionNeeds` is what must still change before real users arrive: localhost addresses, test Stripe keys, an unconfirmed sender. Work from that list, not from memory.

`list_apps` / `bridge app list` shows which apps the developer has.

## Ask the developer

Product questions. Ask, wait, never guess.

1. **Is the app you have been building with already serving real users?** If yes, it is the production app. If no, see "a separate production app" below.
2. **What is the production address of the frontend** (and of the backend)?
3. **Does each social sign-in provider use a different provider app in production?** If so, the developer saves its client id and secret in the dashboard (Authentication › Login) or with `bridge auth providers set` in their own terminal. Never ask for them.
4. **Which Stripe account should receive the money?** The developer enters its live keys (`sk_live_…`, `pk_live_…`) in the Bridge dashboard, or runs `bridge stripe connect --live` in their own terminal (it asks for the secret key without echo). Never ask for a key; if they paste one into the chat, don't use it.
5. **Which address and name should emails come from** in production?

**Only changed when you pass them.** No tool sets these on its own; left out, the current value stays: `update_app` (`uiUrl`, `allowedOrigins`) · `setup_communication` (`fromAddress`, `fromName`).

## Decide yourself

- **A separate Bridge app for production** when the current one has no real users. Reason: test users, test Stripe keys and localhost addresses stay out of production. Create it with `bridge app create --name <name> --browser-origin <url> --email-links <url>/auth`, with the frontend's real production address (MCP: `create_app`, then `use_app`); a backend-only app gets just `--name`. Copy flags across with `bridge flag export` then `bridge flag import`, and recreate each plan with `bridge plan apply`.
- **Production settings carry the production app's issuer.** Reason: the issuer names the app; a leftover development issuer sends production sign-ins to the wrong app.
- **Add production addresses; remove localhost ones only from the production app.** Reason: removing them from the development app breaks local work.
- **Add addresses one at a time** (`bridge app address add`). Through the MCP, `update_app` `allowedOrigins` replaces the whole list: read it first.
- **The server's production key is the developer's own: they make it on the production app, with a privilege for each job the server does, and set it straight in their hosting's secrets.** You never make, read or handle it: tell them which privileges it needs. Reason: a key acts for one app only, and never belongs in a browser bundle (`PUBLIC_*`, `VITE_*`); privileges are set when the key is made, so to add one they make a new key and revoke the old one (`bridge key revoke <id>`, MCP `revoke_api_token`). Look at what the development key holds (`bridge key list`, MCP `list_api_tokens`) and name the same privileges for the production key:

  | The server… | Privilege |
  |---|---|
  | counts usage or holds plan limits (`@RequireQuota`, `usage.hold`, `usage.count`) | `billing.usage:write` |
  | reads flags with the key | `flags.discoveries:write` |
  | sends the app's emails and messages | `communication.emails:send` |
  | sends the app's own events to its event log | `events.app:write` |
  | reads a workspace's plan and usage from a job with no person | `billing:read` |

  They make it in the Bridge dashboard, or in their own terminal with, for example, `bridge key create --name "production server" --privilege billing.usage:write --privilege flags.discoveries:write`; the secret is shown to them once. `bridge key privileges` lists every privilege a key can hold.
- **Register the production return address in every social provider's console.** Reason: providers refuse returns they do not know.

## Do it

| Step | MCP | CLI |
|---|---|---|
| Readiness checklist | `get_setup_status` | `bridge setup status` |
| Create a production app | `create_app`, then `use_app` | `bridge app create --name <name>` (it becomes the app commands act on) |
| Production addresses | `update_app` | `bridge app address add https://app.example.com --use browser-origin`, `bridge app address add https://app.example.com/auth --use email-links` |
| A key for the production server | — (the developer makes it, as above) | — (the developer makes it, as above) |
| Live Stripe keys | — (the developer, in the Bridge dashboard) | — (the developer runs `bridge stripe connect --live --publishable-key pk_live_…` in their own terminal) |
| Email sender | `setup_communication` | `bridge setup communication --from-address … --from-name …` |
| Copy flags | `export_feature_flags`, `import_feature_flags` | `bridge flag export --out flags.json`, `bridge flag import flags.json` |
| Copy a plan | `apply_plan` | `bridge plan apply plan.json` |

## Where this connects

- **Login:** addresses and provider credentials.
- **Payments:** live keys, and plans on the production app.
- **Feature control:** flags are per app.
- **Look and feel:** a confirmed sender address.
