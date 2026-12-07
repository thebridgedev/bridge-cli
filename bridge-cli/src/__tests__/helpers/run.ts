import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStore, type SessionStore } from '../../auth/store';
import type { Deps } from '../../commands/context';
import type { Fetch } from '../../core/http';
import { exitCodeOf } from '../../core/errors';
import { errorBody, type Io } from '../../io';
import { buildProgram } from '../../program';
import { ISSUER, type FakeBridge } from './fake-bridge';

export interface Run {
  results: unknown[];
  errors: Record<string, unknown>[];
  infos: string[];
  texts: string[];
  /** stdout and stderr in the order written: `out:` a result or text, `err:` a message or an error. */
  order: string[];
  exitCode: number;
  readonly output: string;
  /** The one result, for commands that give one. */
  readonly data: any;
  readonly error: Record<string, unknown> | undefined;
}

export interface RunOptions {
  stdin?: string;
  interactive?: boolean;
  answers?: string[];
  env?: Record<string, string>;
  openBrowser?: Deps['openBrowser'];
  fetch?: Fetch;
  /** The CLI's version, which it tells Bridge for the app it acts on. */
  version?: string;
  /** The folder of the package's own copy of its guides. */
  bundledGuides?: string;
}

/** A CLI with its own config dir, a file token store and the fake Bridge. */
export function createCli(fake: FakeBridge, base: { env?: Record<string, string>; store?: (dir: string) => SessionStore; updates?: Deps['updates']; now?: () => number; version?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-cli-test-'));
  const env: Record<string, string> = { BRIDGE_CONFIG_DIR: dir, BRIDGE_TOKEN_STORE: 'file', BRIDGE_ISSUER: ISSUER, ...base.env };

  async function run(args: string[], options: RunOptions = {}): Promise<Run> {
    const results: unknown[] = [];
    const errors: Record<string, unknown>[] = [];
    const infos: string[] = [];
    const texts: string[] = [];
    const order: string[] = [];
    let exitCode = 0;
    const answers = [...(options.answers ?? [])];
    const io: Io = {
      result: (data) => {
        results.push(JSON.parse(JSON.stringify(data ?? null)));
        order.push('out:result');
      },
      text: (content) => {
        texts.push(content);
        order.push('out:text');
      },
      info: (message) => {
        infos.push(message);
        order.push(`err:${message}`);
      },
      error: (error) => {
        errors.push(errorBody(error));
        order.push('err:error');
        exitCode = exitCodeOf(error);
      },
      interactive: options.interactive ?? false,
      ask: async () => answers.shift() ?? '',
      askHidden: async () => answers.shift() ?? '',
      readStdin: async () => options.stdin ?? '',
      setExitCode: (code) => {
        exitCode = code;
      },
    };
    const program = buildProgram({
      fetch: options.fetch ?? fake.fetch,
      env: { ...env, ...options.env },
      io,
      openBrowser: options.openBrowser ?? (async () => ({ ok: false })),
      store: base.store ?? ((configDir) => new FileStore(configDir)),
      now: base.now ?? fake.now,
      ...(base.updates === undefined ? {} : { updates: base.updates }),
      signInTimeoutMs: 5_000,
      // Short-code polling waits on the fake's clock, never the real one.
      sleep: async (ms: number) => fake.advance(ms),
      ...(options.version === undefined ? {} : { version: options.version }),
      ...(options.bundledGuides === undefined ? {} : { bundledGuides: options.bundledGuides }),
    }, base.version);
    // commander's own refusals (a missing option, an unknown command) throw instead of exiting, on every command.
    const quiet = (command: typeof program) => {
      command.exitOverride();
      command.configureOutput({ writeOut: (s) => texts.push(s), writeErr: (s) => infos.push(s) });
      command.commands.forEach(quiet);
    };
    quiet(program);
    try {
      await program.parseAsync(['node', 'bridge', ...args]);
    } catch (error) {
      // commander's own refusals (a missing option, an unknown command).
      errors.push({ code: 'usage', message: error instanceof Error ? error.message : String(error) });
      exitCode = exitCode || 1;
    }
    return {
      results,
      errors,
      infos,
      texts,
      order,
      exitCode,
      /** Everything the command wrote: stdout and stderr. */
      get output() {
        return JSON.stringify([results, errors, infos, texts]);
      },
      get data() {
        return results[results.length - 1] as any;
      },
      get error() {
        return errors[errors.length - 1];
      },
    };
  }

  return {
    dir,
    env,
    run,
    /** Signs in with the password, in the person's only workspace, and checks it worked. */
    /** Signs in with a password. The session may delete (`--allow-delete`) unless the test passes its own flags: a plain `--password` session holds no delete privilege. */
    async signIn(email = 'dev@example.com', password = 'correct horse', flags: string[] = ['--allow-delete']) {
      const done = await run(['auth', 'login', '--password', '--email', email, '--password-stdin', ...flags], { stdin: `${password}\n` });
      if (done.exitCode !== 0) throw new Error(`sign-in failed: ${JSON.stringify(done.errors)}`);
      return done;
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
