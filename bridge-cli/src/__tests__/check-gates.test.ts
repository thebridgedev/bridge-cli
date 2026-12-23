/**
 * `bridge check gates`. The fixtures are checks a coding agent wrote in a real
 * run: a `canManageTeam` built from role names and analytics behind
 * `<Entitled>`. The command lists the plan-feature check with the flag to use
 * instead and exits 1. Reading the role or privileges is no finding (TBP-1367):
 * they are available to app code for display and the developer's own choices.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildProgram } from '../program';
import { checkGates, formatGateReport } from '../commands/check.command';
import { codeGateFindings, docGateViolations } from '../gate-rules';

let root: string;
const write = (path: string, body: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-gates-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('bridge check gates', () => {
  it('is a registered command', () => {
    const program = buildProgram({ fetch: async () => new Response(null), env: {}, io: {} as never, openBrowser: async () => ({ ok: false }) });
    const check = program.commands.find((c) => c.name() === 'check')!;
    expect(check.commands.map((c) => c.name())).toContain('gates');
  });

  it('finds a real run: <Entitled> on a page, and leaves the role list in the layout alone', () => {
    write(
      'src/routes/+layout.ts',
      "const canManageTeam = ['OWNER', 'ADMIN'].includes(profile?.role ?? '');\nexport const load = () => ({ canManageTeam });\n",
    );
    write(
      'src/routes/analytics/+page.svelte',
      '<script>import { Entitled } from "@nebulr-group/bridge-svelte";</script>\n<Entitled to="analytics">\n  <Chart />\n</Entitled>\n',
    );
    const { scanned, findings } = checkGates(root);
    expect(scanned).toBe(2);
    expect(findings.map((f) => [f.file, f.line, f.kind])).toEqual([
      ['src/routes/analytics/+page.svelte', 2, 'plan-feature'],
    ]);
    expect(findings[0].instead).toContain('bridge:billing.entitlement.analytics eq true');
  });

  it.each([
    ["@RequireRole('ADMIN')", 'removed-api'],
    ["bridge.protect({ role: 'ADMIN' })", 'removed-api'],
    ["{#if $entitlements.can('exports')}", 'plan-feature'],
    ["@RequireEntitlement('analytics')", 'plan-feature'],
    ["const pro = subscription.plan.key === 'pro';", 'plan-name'],
    ["if (planKey == 'enterprise') enableSso();", 'plan-name'],
    ["{ path: '/reports/*', privilege: 'AUTHENTICATED', plans: ['pro'] }", 'removed-api'],
  ])('flags %s', (line, kind) => {
    expect(codeGateFindings(line, 'x.ts').map((f) => f.kind)).toContain(kind);
  });

  it.each([
    '<FeatureFlag key="analytics"><Chart /></FeatureFlag>',
    "{ match: '/admin/*', featureFlag: 'admin-area', redirectTo: '/' }",
    "@RequireFeatureFlag('admin-area')",
    '<QuotaGate metric="exports"><button>Export</button></QuotaGate>',
    "@RequireQuota('exports')",
    'const canEdit = post.authorId === user.id;',
    '<span class="badge">{$profile.role}</span>',
    "// if (user.role === 'ADMIN') was the old way",
    "@RequirePrivilege('USER_READ')",
    // TBP-1367: the role and privileges are available to app code.
    "{#if $profile.role === 'ADMIN'}",
    "if (user.role !== 'OWNER') throw error(403);",
    "if (claims.privileges?.includes('reports:read')) show();",
    '<span>{session.workspace.role}</span>',
    "{#if session.workspace.privileges.includes('users:write')}",
    "const canManageTeam = ['OWNER', 'ADMIN'].includes(session.workspace.role);",
    "if (actor.privileges.includes('reports:read')) return report;",
    "case 'ADMIN':",
  ])('leaves alone %s', (line) => {
    expect(codeGateFindings(line, 'x.ts')).toEqual([]);
  });

  it('flags a route rule on a privilege in a guide, by either name format, never ANONYMOUS or AUTHENTICATED', () => {
    expect(docGateViolations("Use `{ path: '/team/*', privilege: 'users:write' }` for admins.").map((v) => v.rule)).toEqual(['a route rule on a privilege']);
    expect(docGateViolations("Use `{ path: '/team/*', privilege: 'USER_WRITE' }` for admins.").map((v) => v.rule)).toEqual(['a route rule on a privilege']);
    expect(docGateViolations("Use `{ path: '/api/*', privilege: 'AUTHENTICATED', featureFlag: 'api' }`.")).toEqual([]);
  });

  it('names the flag only when the key is written out', () => {
    expect(codeGateFindings("{#if $entitlements.can('exports')}", 'x.svelte')[0].instead).toContain('A flag `exports`');
    expect(codeGateFindings('<Entitled to={entitlementKey}>', 'x.svelte')[0].instead).toContain('A flag `<feature>`');
  });

  it('keeps a direct check the developer asked for when the line is marked', () => {
    const src = "// bridge-gate-exception: the developer asked for no flag\n{#if $entitlements.can('exports')}\n";
    expect(codeGateFindings(src, 'x.svelte')).toEqual([]);
  });

  it('skips dependencies, build output and tests', () => {
    write('node_modules/pkg/index.js', "if (planKey === 'pro') x();");
    write('.svelte-kit/output/a.js', "if (planKey === 'pro') x();");
    write('src/lib/a.test.ts', "expect(planKey === 'pro').toBe(true);");
    write('src/lib/ok.ts', 'export const ok = 1;');
    expect(checkGates(root)).toEqual({ scanned: 1, findings: [] });
  });

  it('reports clean and dirty in words an agent acts on', () => {
    expect(formatGateReport(12, [])).toMatch(/12 files checked, no direct/);
    write('src/a.ts', "if (planKey === 'pro') x();");
    write('src/b.svelte', '<span>{session.workspace.role}</span>');
    const { scanned, findings } = checkGates(root);
    const report = formatGateReport(scanned, findings);
    expect(report).toMatch(/^bridge check gates: 1 direct check in 2 files\./);
    expect(report).toContain('src/a.ts:1  plan-name check');
    expect(report).toContain('instead: List the feature on the plans that sell it');
    expect(report).toContain("Every gate is best made a feature flag: the flag's rule says why");
    expect(report).toContain("On the page they are never a security check:\nyour server must check again (with a flag or the server Actor's privileges).");
    expect(report).toContain('bridge-gate-exception');
  });
});
