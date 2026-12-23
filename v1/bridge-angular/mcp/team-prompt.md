# Bridge Angular — Team (bridge-angular 1.0)

You are adding **team management** to an Angular app with `@nebulr-group/bridge-angular` 1.0: people see who is in their workspace, invite others, change roles, remove members, and edit the workspace and their own profile. If Bridge is not set up in the project yet, do `bridge guide angular` (MCP: `get_integration_guide topic=integration framework=angular`) first.

## The one rule for app code

**Every gate is best made a feature flag.** Who may manage the team is the standard flag `bridge-team-manage` (default rule: `bridge:privileges contains users:write`); who may see the team page is a flag too. `workspace().role` and the session's `workspace.role` and `workspace.privileges` are for display and your own choices; on the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). Bridge checks every team change again on its side, so a person without the right is refused even if they reach the action another way, and the panel shows Bridge's reason.

## Decide first: roles are the developer's

Which roles exist and what each may do are product decisions: ask the developer, then:

| | MCP | CLI 1.0 |
|---|---|---|
| See them | `list_roles`, `list_privileges` | `bridge role list`, `bridge privilege list` |
| A role | `create_role`, `update_role` | `bridge role create <key> --name <name> --privilege <p>` (repeat `--privilege`), `bridge role update <role> --privilege <p>` |
| The role new members get | `set_default_role` | `bridge role set-default <role>` |
| A privilege of the app's own | `create_privilege` | `bridge privilege create <key> --description "…"` |

Privileges are named `resource:action` (`users:write`, `billing:manage`, `reports:read`). Read the app's real roles before writing any rule: what a role can do is only the default setup.

## The panel is already there

`BridgeAuthRoutes` serves the team panel at `/auth/team`, and `<bridge-profile-menu>` links to it behind `bridge-team-manage`. An app that uses the profile menu needs nothing more. To place the panel on a page of the app's own:

```ts
// src/app/settings/team-page.ts
import { Component } from '@angular/core';
import { TeamPanel } from '@nebulr-group/bridge-angular/team';

@Component({
  selector: 'app-team-page',
  imports: [TeamPanel],
  template: `<bridge-team-panel />`,
})
export class TeamPage {}
```

| Tab | What it does |
|---|---|
| Members | The workspace's members, with search; change a member's role or disable them; remove a member after showing what that removes |
| Invites | Pending invites; send one again (the old link stops working) or revoke it. An invite lasts 30 days |
| Workspace | The workspace's name and logo |
| Profile | The person's own name and phone number |
| Activity | Who did what, and when: only with `[showActivityTab]="true"`, shown to people with the `bridge-audit-read` flag |

Everyone sees the member list and their own profile; inviting, changing roles, removing members and editing the workspace need `bridge-team-manage`. Inputs: `defaultTab` (`members`, `invites`, `activity`, `workspace` or `profile`), `[showInvitesTab]`, `[showWorkspaceTab]`, `[showProfileTab]` (each `true` by default), `[showActivityTab]` (`false` by default), `onError` (a function input), `tabBar` (an `<ng-template>`), `class` and `style`.

The roles offered when inviting or editing are the ones the person may give. Bridge emails the invite's link to the app's email-links address, where `/auth/invite` (served by `BridgeAuthRoutes`) takes it; without an email-links address, sending is refused with a message saying so (`bridge app address add <origin>/auth --use email-links`, MCP `update_app` `uiUrl`). A workspace can send 50 invites an hour and 200 a day. The panel refreshes within a second when a member joins, changes or leaves (Live updates).

**Seats.** A plan's `seats` limit (`bridge plan limit set <plan> seats=5`, MCP `set_plan_quota`) is counted by Bridge from the workspace's members, and Bridge refuses an invite over it with an upgrade path. There is no seat check to write in the browser.

## The team page in the navigation and the routes

The page and its link follow a flag the developer agrees on: the standard `bridge-team-manage` for "only people who manage the team", or a flag of their own.

```ts
// src/app/app.routes.ts
{ path: 'settings/team', component: TeamPage },
```

```ts
// src/app/app.config.ts
provideBridge({
  issuer: environment.bridgeIssuer,
  rules: [
    { match: '/', public: true },
    { match: '/settings/team', featureFlag: 'bridge-team-manage', redirectTo: '/' },
  ],
});
```

```html
<bridge-feature-flag key="bridge-team-manage"><a routerLink="/settings/team">Team</a></bridge-feature-flag>
```

When everyone in the workspace should see the member list, leave the rule without `featureFlag`: the panel itself hides what a person may not do.

## Using one piece

`MemberList`, `InviteList`, `InviteDialog`, `EditMemberDialog`, `ConfirmDialog`, `WorkspaceForm`, `ProfileForm` and `ActivityList` (`<bridge-member-list>`, `<bridge-invite-dialog>`, …), from `@nebulr-group/bridge-angular/team`, are the panel's parts, to place on your own pages; each takes `class` and `style`. The dialogs open with `[open]` and say they closed through a function input, `onclose`:

```ts
import { Component, signal } from '@angular/core';
import { InviteDialog } from '@nebulr-group/bridge-angular/team';

@Component({
  selector: 'app-invite-button',
  imports: [InviteDialog],
  template: `
    <button type="button" (click)="inviting.set(true)">Invite</button>
    <bridge-invite-dialog [open]="inviting()" [onclose]="close" />
  `,
})
export class InviteButton {
  protected readonly inviting = signal(false);
  protected readonly close = () => this.inviting.set(false);
}
```

Put the invite button behind `<bridge-feature-flag key="bridge-team-manage">`. For your own screens, the client has the same calls:

```ts
import { getBridge } from '@nebulr-group/bridge-angular';

const members = await getBridge().team.members.list({ search: 'ann' });
await getBridge().team.invites.create({ email: 'ann@example.com', role: 'MEMBER' });
```

Which role an invitee gets is the developer's decision: ask, never pick one. `workspaces()` lists the person's workspaces, `me()` their profile; switching workspace is `/auth/workspaces`. Outside the app, name the workspace: without it the CLI acts on the developer's own workspace on Bridge, not one of the app's. Find it with `bridge workspace list` (MCP: `list_tenants`), then `bridge member list --workspace <id>`, `bridge invite send <email> --role <role> --workspace <id>`, `bridge invite list --workspace <id>` (MCP: `list_users` with `tenantName`, `invite_user` with `tenantId` or `tenantName`). The app's API reads the workspace and its members with its backend package (`bridge guide express team`, `bridge guide nestjs team`).
