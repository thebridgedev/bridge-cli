# Bridge Next.js — Team (bridge-nextjs 1.0)

You are adding **team management** to a Next.js app (App Router) with `@nebulr-group/bridge-nextjs` 1.0: people see who is in their workspace, invite others, change roles, remove members, and edit the workspace and their own profile. If Bridge is not set up in the project yet, do `bridge guide nextjs` (MCP: `get_integration_guide topic=integration framework=nextjs`) first.

## The one rule for app code

**Every gate is best made a feature flag.** Who may manage the team is the standard flag `bridge-team-manage` (default rule: `bridge:privileges contains users:write`); who may see the team page is a flag too. The workspace's `role` and the session's `workspace.role` and `workspace.privileges` are for display and your own choices; on the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). Bridge checks every team change again on its side, so a person without the right is refused even if they reach the action another way, and the panel shows Bridge's reason.

## Decide first: roles are the developer's

Which roles exist and what each may do are product decisions: ask the developer, then:

| | MCP | CLI 1.0 |
|---|---|---|
| See them | `list_roles`, `list_privileges` | `bridge role list`, `bridge privilege list` |
| A role | `create_role`, `update_role` | `bridge role create <key> --name <name> --privilege <p>` (repeat `--privilege`), `bridge role update <role> --privilege <p>` |
| The role new members get | `set_default_role` | `bridge role set-default <role>` |
| A privilege of the app's own | `create_privilege` | `bridge privilege create <key> --description "…"` |

Privileges are named `resource:action` (`users:write`, `billing:manage`, `reports:read`). Read the app's real roles before writing any rule: what a role can do is only the default setup.

## The team page is already there

`<BridgeAuthRoutes>` serves the team panel at `/auth/team` for signed-in people, and `<ProfileMenu>` links to it behind `bridge-team-manage`. With the account menu in place there is nothing more to add. For a team page inside the app's own settings, add the panel to a page:

```tsx
// app/settings/team/page.tsx
import { TeamPanel } from '@nebulr-group/bridge-nextjs';

export default function Team() {
  return <TeamPanel />;
}
```

| Tab | What it does |
|---|---|
| Members | The workspace's members, with search; change a member's role or disable them; remove a member after showing what that removes |
| Invites | Pending invites; send one again (the old link stops working) or revoke it. An invite lasts 30 days |
| Workspace | The workspace's name and logo |
| Profile | The person's own name and phone number |
| Activity | Who did what and when; off unless `showActivityTab`, and shown on the `bridge-audit-read` flag |

Everyone sees the member list and their own profile; inviting, changing roles, removing members and editing the workspace need `bridge-team-manage`. Props: `defaultTab`, `showInvitesTab`, `showWorkspaceTab`, `showProfileTab` (each `true` by default), `showActivityTab`, `className` and `style`; `onError` and `tabBar` take functions, so set them from a client component (`'use client'`).

The roles offered when inviting or editing are the ones the person may give. Bridge emails the invite's link to the app's email-links address, where `/auth/invite` (served by `<BridgeAuthRoutes>`) takes it; without an email-links address, sending is refused with a message saying so (CLI `bridge app address add <origin>/auth --use email-links`; MCP `update_app` with `uiUrl`). The panel refreshes within a second when a member joins, changes or leaves (Live updates).

**Seats.** A plan's `seats` limit (CLI `bridge plan limit set <plan> seats=5`; MCP `set_plan_quota`) is counted by Bridge from the workspace's members, and Bridge refuses an invite over it with an upgrade path. There is no seat check to write.

## The team page in the navigation and the rules

The page and its link follow a flag the developer agrees on: the standard `bridge-team-manage` for "only people who manage the team", or a flag of their own.

```ts
// rules.ts
export const rules = [
  { match: '/', public: true },
  { match: '/settings/team', featureFlag: 'bridge-team-manage', redirectTo: '/' },
];
```

```tsx
<FeatureFlag flagKey="bridge-team-manage"><a href="/settings/team">Team</a></FeatureFlag>
```

When everyone in the workspace should see the member list, leave the page without `featureFlag`: the panel itself hides what a person may not do.

## Using one piece

`MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm` and `ProfileForm` are the panel's parts, to place on your own pages; each takes `className` and `style`. For your own screens, in a client component, the client has the same calls:

```ts
import { getBridge } from '@nebulr-group/bridge-nextjs';

const members = await getBridge().team.members.list({ search: 'ann' });
await getBridge().team.invites.create({ email: 'ann@example.com', role: 'MEMBER' });
```

On the server, with the app key: `bridge.management` from `@nebulr-group/bridge-nextjs/server` (workspaces, members, users). `useWorkspaces()` lists the person's workspaces, `useMe()` their profile; switching workspace is `/auth/workspaces`. Outside the app, name the customer's workspace every time; without it the CLI acts on the developer's own workspace on Bridge, not the app's:

| | MCP | CLI 1.0 |
|---|---|---|
| Find the workspace | `list_tenants` (each with its `id` and `name`) | `bridge workspace list` (`--search <name>` to narrow it) |
| Its members | `list_users` with `tenantName` | `bridge member list --workspace <id>` |
| Invite someone | `invite_user` with `tenantId` (or `tenantName`), `email` and `role` | `bridge invite send <email> --role <role> --workspace <id>` |
| Its open invites | the panel's Invites tab | `bridge invite list --workspace <id>` |

The role an invitee gets is the developer's decision: ask before inviting.

## The finished team management

- Roles and privileges are the developer's answers.
- The team panel is reachable: `/auth/team` from `<ProfileMenu>`, or a page that renders `<TeamPanel />` (or its parts).
- The page and its link follow a flag, never a role check.
- The app has an email-links address, so invites reach `/auth/invite`.
