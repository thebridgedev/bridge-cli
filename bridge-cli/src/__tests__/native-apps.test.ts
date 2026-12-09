/**
 * The app's iPhone and Android apps and the passkey files Bridge writes for them (TBP-1247): `bridge app native-apps`
 * lists them with the passkey domain, `bridge app native-apps files` prints the apple-app-site-association and
 * assetlinks.json files, or writes them under `--out <dir>/.well-known/`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLUGIN_NOTE } from '../commands/native-apps.command';
import { createFakeBridge, type FakeBridge } from './helpers/fake-bridge';
import { createCli } from './helpers/run';

let fake: FakeBridge;
let cli: ReturnType<typeof createCli>;
let appId: string;
let out: string;
const FINGERPRINT = Array.from({ length: 32 }, () => 'AB').join(':');

beforeEach(async () => {
  fake = createFakeBridge();
  fake.addPerson({ email: 'dev@example.com', password: 'correct horse' });
  cli = createCli(fake);
  await cli.signIn();
  appId = fake.addApp({ name: 'Demo', owner: 'ws-1' });
  fake.setYourApp(appId, { mode: 'production', main: 'https://acme.com', addresses: [{ url: 'https://acme.com', uses: ['browser-origin'] }] });
  await cli.run(['app', 'use', appId]);
  out = mkdtempSync(join(tmpdir(), 'bridge-cli-native-'));
});
afterEach(() => {
  expect(fake.violations).toEqual([]);
  cli.cleanup();
  rmSync(out, { recursive: true, force: true });
});

const iosOnly = () => fake.setNativeApps(appId, { ios: [{ teamId: 'ABCDE12345', bundleId: 'com.acme.app' }], android: [] });
const both = () =>
  fake.setNativeApps(appId, { ios: [{ teamId: 'ABCDE12345', bundleId: 'com.acme.app' }], android: [{ packageName: 'com.acme.app', sha256CertFingerprints: [FINGERPRINT] }] });

describe('app native-apps', () => {
  it('lists the registered apps and the passkey domain', async () => {
    both();
    const done = await cli.run(['app', 'native-apps']);
    expect(done.errors).toEqual([]);
    expect(fake.requests.some((r) => r.method === 'GET' && r.path === `/v2/identity-access/apps/${appId}/sign-in-settings/native-apps`)).toBe(true);
    expect(done.data).toMatchObject({
      passkeyDomain: 'acme.com',
      ios: [{ teamId: 'ABCDE12345', bundleId: 'com.acme.app' }],
      android: [{ packageName: 'com.acme.app', sha256CertFingerprints: [FINGERPRINT] }],
    });
  });

  it('shows none, and the step to take, while no app is registered', async () => {
    const done = await cli.run(['app', 'native-apps']);
    expect(done.data).toMatchObject({ passkeyDomain: 'acme.com', ios: [], android: [], steps: ['Register the iPhone or Android apps first.'] });
  });
});

describe('app native-apps files', () => {
  it('prints both files with their exact contents and where to serve them', async () => {
    both();
    const done = await cli.run(['app', 'native-apps', 'files']);
    expect(done.errors).toEqual([]);
    expect(done.data.files).toEqual([
      { path: '/.well-known/apple-app-site-association', url: 'https://acme.com/.well-known/apple-app-site-association', contentType: 'application/json', contents: { webcredentials: { apps: ['ABCDE12345.com.acme.app'] } } },
      {
        path: '/.well-known/assetlinks.json',
        url: 'https://acme.com/.well-known/assetlinks.json',
        contentType: 'application/json',
        contents: [{ relation: ['delegate_permission/common.get_login_creds'], target: { namespace: 'android_app', package_name: 'com.acme.app', sha256_cert_fingerprints: [FINGERPRINT] } }],
      },
    ]);
    const said = done.infos.join('\n');
    expect(said).toContain('https://acme.com/.well-known/apple-app-site-association (application/json):\n{\n  "webcredentials": {');
    expect(said).toContain(PLUGIN_NOTE);
  });

  it('writes only the files that exist under --out/.well-known/, exactly as Bridge gives them', async () => {
    iosOnly();
    const done = await cli.run(['app', 'native-apps', 'files', '--out', out]);
    expect(done.errors).toEqual([]);
    const aasa = join(out, '.well-known', 'apple-app-site-association');
    expect(JSON.parse(readFileSync(aasa, 'utf8'))).toEqual({ webcredentials: { apps: ['ABCDE12345.com.acme.app'] } });
    expect(existsSync(join(out, '.well-known', 'assetlinks.json'))).toBe(false);
    expect(done.data.written).toEqual([aasa]);
  });

  it('writes nothing and says why while there is no file', async () => {
    const done = await cli.run(['app', 'native-apps', 'files', '--out', out]);
    expect(done.data).toMatchObject({ files: [], written: [] });
    expect(existsSync(join(out, '.well-known'))).toBe(false);
    expect(done.infos.join(' ')).toContain('Register the iPhone or Android apps first.');
  });

  it('says to set a main address first when the app has none', async () => {
    both();
    fake.setYourApp(appId, { mode: 'development', main: null, addresses: [] });
    const done = await cli.run(['app', 'native-apps', 'files']);
    expect(done.data).toMatchObject({ passkeyDomain: null, files: [] });
  });
});
