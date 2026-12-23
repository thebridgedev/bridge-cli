// `bridge check gates`.
//
// Every gate is best made a feature flag. This command lists each direct plan
// or plan-feature check and each removed gate API in the project with the flag
// to use instead, and exits 1 while any is left. Reading the signed-in person's
// role or privileges is no finding: they are available to app code for display
// and the developer's own choices; on the page they are never a security check:
// your server must check again (with a flag or the server Actor's privileges).
//
// Local and read-only: it reads the developer's sources and calls nothing.

import { Command } from 'commander';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Deps } from './context.js';
import {
  GATE_EXCEPTION_MARKER,
  SKIPPED_DIRS,
  codeGateFindings,
  isScannedSource,
  type GateFinding,
} from '../gate-rules.js';
import { MCP_EXCEPTION_MARKER, mcpFindings, type McpFinding } from '../mcp-rules.js';

export function projectSourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      let stat;
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        if (!SKIPPED_DIRS.has(name) && !name.startsWith('.')) walk(path);
      } else if (isScannedSource(name)) {
        out.push(path);
      }
    }
  };
  walk(root);
  return out.sort();
}

export function checkGates(root: string): { scanned: number; findings: GateFinding[] } {
  const files = projectSourceFiles(root);
  const findings = files.flatMap((file) => codeGateFindings(readFileSync(file, 'utf-8'), relative(root, file)));
  return { scanned: files.length, findings };
}

/** `bridge check mcp`: the project's MCP endpoints over HTTP that have no Bridge guard in MCP mode. */
export function checkMcp(root: string): { scanned: number; findings: McpFinding[] } {
  const files = projectSourceFiles(root);
  const findings = mcpFindings(files.map((file) => ({ file: relative(root, file), source: readFileSync(file, 'utf-8') })));
  return { scanned: files.length, findings };
}

export function formatMcpReport(scanned: number, findings: McpFinding[]): string {
  if (findings.length === 0) return `bridge check mcp: ${scanned} files checked, no MCP endpoint without Bridge's guard.\n`;
  const lines = [
    `bridge check mcp: ${findings.length} MCP endpoint${findings.length === 1 ? '' : 's'} without Bridge's guard in ${scanned} files.`,
    '',
    'Assistants only connect to an MCP endpoint that tells them where to sign in, and every call must carry a checked user.',
    '',
  ];
  for (const f of findings) {
    lines.push(`${f.file}:${f.line}  MCP endpoint`);
    lines.push(`    ${f.text}`);
    lines.push(`    instead: ${f.instead}`);
    lines.push('');
  }
  lines.push(`An endpoint protected another way stays with a \`// ${MCP_EXCEPTION_MARKER}: <reason>\` comment in its file.`);
  return lines.join('\n') + '\n';
}

const KIND_LABEL: Record<GateFinding['kind'], string> = {
  'plan-feature': 'plan-feature check',
  'plan-name': 'plan-name check',
  'removed-api': 'removed API',
};

export function formatGateReport(scanned: number, findings: GateFinding[]): string {
  if (findings.length === 0) {
    return `bridge check gates: ${scanned} files checked, no direct plan or plan-feature checks and no removed gate APIs.\n`;
  }
  const lines = [
    `bridge check gates: ${findings.length} direct check${findings.length === 1 ? '' : 's'} in ${scanned} files.`,
    '',
    "Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout),",
    'and the app\'s owner can change it in the dashboard without a code change. The signed-in person\'s role and privileges',
    'are also available to app code, for display and your own choices. On the page they are never a security check:',
    "your server must check again (with a flag or the server Actor's privileges).",
    'Replace each check below, then run this again until it is clean. The flag rules themselves are set with',
    '`bridge flag rule add`; read the app\'s roles first with `bridge role list`.',
    '',
  ];
  for (const f of findings) {
    lines.push(`${f.file}:${f.line}  ${KIND_LABEL[f.kind]}`);
    lines.push(`    ${f.text}`);
    lines.push(`    instead: ${f.instead}`);
    lines.push('');
  }
  lines.push(
    'Not gates, and fine as they are: plan limits (`<QuotaGate>`, `useQuota`, `@RequireQuota`, `bridge.requireQuota`) and permission on one',
    `specific record ("only the author edits their post"). A direct check the developer explicitly asked for stays with a`,
    `\`// ${GATE_EXCEPTION_MARKER}: <reason>\` comment on the line or the line above.`,
  );
  return lines.join('\n') + '\n';
}

export function registerCheckCommands(program: Command, deps: Deps): void {
  const check = program.command('check').description('Check the project against Bridge\'s rules (local, read-only)');

  check
    .command('gates')
    .description(
      'List every direct plan or plan-feature check and removed gate API in the project, with the flag to use instead. Reading the role or privileges is fine. Exits 1 while any is left.',
    )
    .option('--cwd <path>', 'Project directory (defaults to current)', process.cwd())
    .option('--json', 'Print the findings as JSON')
    .action((opts: { cwd: string; json?: boolean }) => {
      try {
        const root = resolve(opts.cwd);
        const { scanned, findings } = checkGates(root);
        if (opts.json) deps.io.result({ scanned, findings });
        else deps.io.text(formatGateReport(scanned, findings));
        if (findings.length > 0) deps.io.setExitCode(1);
      } catch (error) {
        deps.io.error(error);
      }
    });

  check
    .command('mcp')
    .description("Warn about an MCP endpoint over HTTP (the MCP SDK's HTTP transports, a /mcp route) without Bridge's guard in MCP mode. Exits 1 while any is left.")
    .option('--cwd <path>', 'Project directory (defaults to current)', process.cwd())
    .option('--json', 'Print the findings as JSON')
    .action((opts: { cwd: string; json?: boolean }) => {
      try {
        const { scanned, findings } = checkMcp(resolve(opts.cwd));
        if (opts.json) deps.io.result({ scanned, findings });
        else deps.io.text(formatMcpReport(scanned, findings));
        if (findings.length > 0) deps.io.setExitCode(1);
      } catch (error) {
        deps.io.error(error);
      }
    });
}
