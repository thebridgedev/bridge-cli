# Bridge Express 1.0 — Team, workspaces and webhooks

How an Express API on `@nebulr-group/bridge-express` 1.0 works with workspaces and their members: the caller's workspace on each request, the management client for members and invites, and Bridge's webhooks for plan and team changes. If the middleware is not set up yet, do `bridge guide express` (MCP: `get_integration_guide topic=integration framework=express`) first.

## The one rule for app code

**Every gate is best made a feature flag.** Who may manage the team is the standard flag `bridge-team-manage` (default rule: `bridge:privileges contains users:write`), or a flag of the app's own ruled on a privilege. The Actor's `role` and `privileges` are for display and your own choices; the flag stays the gate, and its rule can be changed in the dashboard without a code change. Bridge checks every team change again on its side, so a person without the right is refused even if they reach the action another way.

Two things are not gates and are not flags: **numbers** are plan limits (seats are one, counted by Bridge), and **permission on one specific record** stays in app code.

## Decide first — where does it belong?

| You want | Where |
|---|---|
| The team page: members, invites, roles | The frontend plugin (`TeamPanel`). It calls Bridge directly; the API adds nothing. |
| Scope your own data to the caller's workspace | `bridge.actorOf(req).workspaceId` in every handler |
| Who may manage the team in your own routes | A flag: `bridge-team-manage`, or one of yours ruled on a privilege |
| Members or invites from your server (provisioning, an import, an admin tool) | `bridge.management` |
| React when a workspace, member or subscription changes | A webhook receiver with `verifyWebhook` |
| Which roles exist and what each may do | App configuration, decided with the developer (below) |

## Roles are the developer's

Which roles exist and what each may do are product decisions: ask the developer, then:

| | MCP | CLI 1.0 |
|---|---|---|
| See them | `list_roles`, `list_privileges` | `bridge role list`, `bridge privilege list` |
| A role | `create_role`, `update_role` | `bridge role create <key> --name <name> --privilege <p>` (repeat `--privilege`), `bridge role update <role> --privilege <p>` |
| The role new members get | `set_default_role` | `bridge role set-default <role>` |
| A privilege of the app's own | `create_privilege` | `bridge privilege create <key> --description "…"` |

Privileges are named `resource:action` (`users:write`, `billing:manage`, `reports:read`). Which role an invitee gets is the developer's decision too: ask, never pick one.

## The caller's workspace

```ts
app.get('/projects', async (req, res, next) => {
  try {
    res.json(await projects.findAll({ workspaceId: bridge.actorOf(req)!.workspaceId }));
  } catch (error) {
    next(error);
  }
});
```

The workspace comes from the verified token. Never take it from the body, the query or a header the client sent. A person who belongs to several workspaces switches in the frontend; the next token names the new workspace.

## Members and invites from the server

`bridge.management` calls Bridge's API. Call as the person who called your API when Bridge should apply their privileges:

```ts
import { requireFlag } from '@nebulr-group/bridge-express';

app.get('/team/members', requireFlag('bridge-team-manage'), async (req, res, next) => {
  try {
    res.json(await bridge.management.forCaller(req).workspace.members.list());
  } catch (error) {
    next(error);
  }
});

app.post('/team/invites', requireFlag('bridge-team-manage'), async (req, res, next) => {
  try {
    const { email, role } = req.body as { email: string; role?: string };
    res.status(201).json(await bridge.management.forCaller(req).workspace.invites.send({ email, role }));
  } catch (error) {
    next(error);
  }
});
```

`forCaller(req)` needs a person's `Authorization: Bearer` token on the request (it throws without one). Its `workspace` has `get()`, `update(patch)`, `members.list()`, `members.get(id)`, `members.update(id, patch)`, `members.remove(id)`, `members.deletionPreview(id)`, `invites.list()`, `invites.send({ email, role })`, `invites.cancel(id)` and `billing`. A workspace's own keys (for its CI or integrations): `bridge.management.forCaller(req).workspaceKeys.create({ name, privileges })`, shown once to the person who asked.

With the app key, for work no person started (a provisioning job): `bridge.management.workspaces.create({ name, owner })`, then `bridge.management.workspace(workspaceId)` with the same calls plus `addMember({ email, role })`. The app key needs the privileges those calls ask for; a refusal throws a `BridgeError` (`kind`, `status`, `code`). Seats are counted by Bridge from the members and pending invites: an invite over the plan's `seats` limit is refused by Bridge, with no check to write here.

## Webhooks

Bridge sends the app's server a signed POST for workspace, member and billing changes. **The developer sets this up in the Bridge dashboard** (the app's Webhooks page): the receiver's address (public `https`) and its signing secret. This is the one step with neither an MCP tool nor a CLI command: there is none for webhooks, and the secret is the developer's. The secret never passes through you: the developer puts it in the server's environment as `BRIDGE_WEBHOOK_SECRETS` themselves (in `.env` while developing, in the hosting in production). During a rotation it is `new,old`.

The receiver checks the signature over the body exactly as it arrived, so it takes the raw body and is registered **before** any global `express.json()`:

```ts
import express from 'express';
import { bridgeMiddleware, createBridgeServer, verifyWebhook, WebhookSignatureError, type BridgeWebhookEvent } from '@nebulr-group/bridge-express';

interface Delivery {
  id: string;
  type: string;
  created: number;
  app_id: string;
  workspace_id?: string;
  data: Record<string, unknown>;
}

const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/webhooks/bridge', method: 'POST', public: true },   // public to the middleware: the signature checks it
  ],
});
const secrets = (process.env.BRIDGE_WEBHOOK_SECRETS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const app = express();
app.use(bridge);

app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), async (req, res, next) => {
  let event: BridgeWebhookEvent<Delivery>;
  try {
    event = verifyWebhook<Delivery>({ body: req.body as Buffer, headers: req.headers, secrets });
  } catch (error) {
    if (!(error instanceof WebhookSignatureError)) return next(error);
    return res.status(error.reason === 'no-secret' ? 500 : 401).json({ reason: error.reason });
  }
  try {
    if (event.id !== null && (await seen.has(event.id))) return res.sendStatus(204); // the same id across retries
    switch (event.type) {
      case 'subscription.plan_changed':   // data: { workspaceId, fromPlan, toPlan }
      case 'tenant_user.created':         // data: the member (id, email, role, …)
      case 'tenant_user.deleted':         // data: { id }
        await sync.apply(event.type, event.payload.data);
    }
    if (event.id !== null) await seen.add(event.id);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

app.use(express.json());   // after the receiver
// … the rest of the routes, then app.use(bridgeErrorHandler())
```

`verifyWebhook` checks `Bridge-Signature` (`t=<seconds>,v1=<HMAC-SHA256>`) against the secrets; a delivery older than 5 minutes (`toleranceSeconds`, default 300), signed with another secret, or without the header throws a `WebhookSignatureError` with a `reason` (`no-secret`, `missing`, `malformed`, `too-old`, `mismatch`, `not-json`). The event has `id` and `type` (from `Bridge-Event-Id` and `Bridge-Event-Type`), `timestamp` and the parsed `payload`.

Answer quickly with a `2xx`; Bridge retries a failed delivery for about four days, with the same event id. Handle each id once.

| Area | Types |
|---|---|
| Workspaces | `tenant.created`, `tenant.updated`, `tenant.deleted` |
| Members | `tenant_user.created` (joined: invite accepted or sign-up), `tenant_user.updated` (role or profile), `tenant_user.deleted` (left or removed) |
| Subscriptions | `subscription.created`, `subscription.plan_changed`, `subscription.trial_started`, `subscription.trial_will_end`, `subscription.trial_ended`, `subscription.past_due`, `subscription.reactivated`, `subscription.canceled` |
| Payments and limits | `payment.succeeded`, `payment.failed`, `quota.exhausted`, `entitlements.changed`, `usage.drift_resolved`, `usage.drift_unrecoverable` |

Flag changes are not webhooks: the server reads a caller's flags from Bridge on each request, so a change applies from the next one (feature-flags guide).

## Common mistakes

- Deciding who may manage the team from a role or privilege in a handler: use the standard flag `bridge-team-manage`, whose rule can be changed in the dashboard without a code change (the Actor's `role` and `privileges` are for display).
- Taking the workspace id from the request body.
- A global `express.json()` before the webhook route: the raw body is gone and every signature fails.
- Handling a retried event id twice.
- Building a team page on the backend when the frontend plugin's `TeamPanel` already does it.
