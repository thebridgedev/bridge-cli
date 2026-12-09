import type { Command } from 'commander';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { apps, type NativeAppsGuide, type PasskeyFile } from '../api/apps.js';
import { action, type Deps } from './context.js';

/**
 * The app's own iPhone and Android apps and the two files that let them use its passkeys. Passkeys belong to
 * the app's main domain; iOS and Android let an app use them only when that domain publishes Apple's
 * `apple-app-site-association` and Android's `assetlinks.json` naming the app. Bridge writes both files from the apps
 * registered in the sign-in settings; these commands show them, and write them for hosting.
 */

export const PLUGIN_NOTE = "With Bridge's SvelteKit plugin these are served for you; otherwise host them over https with no redirect as application/json.";

/** The files Bridge has for the app, by the path each is served at under the domain: only those that exist. */
export function passkeyFiles(guide: NativeAppsGuide): { readonly path: string; readonly file: PasskeyFile }[] {
  const files: { path: string; file: PasskeyFile }[] = [];
  if (guide.ios?.file) files.push({ path: '.well-known/apple-app-site-association', file: guide.ios.file });
  if (guide.android?.file) files.push({ path: '.well-known/assetlinks.json', file: guide.android.file });
  return files;
}

/** The registered apps as the guide's files name them: iOS App IDs split into team and bundle, Android packages with their certificates. */
export function registeredApps(guide: NativeAppsGuide) {
  const ios = (guide.ios?.appIds ?? []).map((appId) => {
    const dot = appId.indexOf('.');
    return { teamId: appId.slice(0, dot), bundleId: appId.slice(dot + 1) };
  });
  const contents = guide.android?.file.contents;
  const android = (Array.isArray(contents) ? contents : []).map((entry: { target?: { package_name?: string; sha256_cert_fingerprints?: string[] } }) => ({
    packageName: entry.target?.package_name ?? '',
    sha256CertFingerprints: entry.target?.sha256_cert_fingerprints ?? [],
  }));
  return { ios, android };
}

export function registerNativeAppsCommands(app: Command, deps: Deps): void {
  const native = app
    .command('native-apps')
    .description("The app's registered iPhone and Android apps and the passkey domain. Passkeys belong to the main address's domain");
  native.action(
    action(deps, async (ctx) => {
      const { c, appId } = await ctx.forApp();
      const guide = await apps.nativeApps(c, appId);
      const files = passkeyFiles(guide);
      if (files.length > 0) ctx.io.info('`bridge app native-apps files` prints the files to host on the passkey domain.');
      ctx.io.result({ passkeyDomain: guide.rpId, ...registeredApps(guide), steps: guide.steps });
    }),
  );
  native
    .command('files')
    .description('Print (or with --out write) the apple-app-site-association and assetlinks.json files to host on the passkey domain')
    .option('--out <dir>', 'Write them under <dir>/.well-known/, such as your site\'s static folder')
    .action(
      action(deps, async (ctx, opts: { out?: string }) => {
        const { c, appId } = await ctx.forApp();
        const guide = await apps.nativeApps(c, appId);
        const files = passkeyFiles(guide);
        for (const step of guide.steps) ctx.io.info(step);
        const written: string[] = [];
        for (const { path, file } of files) {
          const body = `${JSON.stringify(file.contents, null, 2)}\n`;
          if (opts.out === undefined) {
            ctx.io.info(`${file.url} (${file.contentType}):\n${body}`);
            continue;
          }
          const target = join(resolve(opts.out), path);
          await mkdir(join(resolve(opts.out), '.well-known'), { recursive: true });
          await writeFile(target, body, 'utf8');
          written.push(target);
          ctx.io.info(`Wrote ${target}: serve it at ${file.url}.`);
        }
        if (files.length > 0) ctx.io.info(PLUGIN_NOTE);
        ctx.io.result({
          passkeyDomain: guide.rpId,
          files: files.map(({ path, file }) => ({ path: `/${path}`, url: file.url, contentType: file.contentType, contents: file.contents })),
          ...(opts.out === undefined ? {} : { written }),
          steps: guide.steps,
        });
      }),
    );
}
