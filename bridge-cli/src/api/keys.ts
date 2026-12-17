import type { BridgeClient } from '../client.js';

export interface Key {
  readonly id: string;
  readonly name: string;
  readonly kind?: string;
  readonly privileges: string[];
  readonly expiresAt: string;
  readonly revoked?: boolean;
  readonly [field: string]: unknown;
}

/** A key just made: the secret is in `key`, shown this once. */
export interface MadeKey extends Key {
  readonly key: string;
}

export interface KeyFields {
  readonly name: string;
  readonly privileges?: string[];
  readonly expiresInDays?: number;
}

/** A privilege an app key may hold, as Bridge lists them for the key form. */
export interface KeyPrivilege {
  readonly key: string;
  readonly description: string;
  /** What cannot be undone, or signs in as someone else. */
  readonly destructive: boolean;
  readonly [field: string]: unknown;
}

export const keys = {
  async privileges(c: BridgeClient, appId: string): Promise<KeyPrivilege[]> {
    return (await c.person<KeyPrivilege[]>('appKeyPrivilegesList', { params: { appId } })).body;
  },
  async list(c: BridgeClient, appId: string): Promise<Key[]> {
    return (await c.person<Key[]>('keysList', { params: { appId } })).body;
  },
  async create(c: BridgeClient, appId: string, fields: KeyFields): Promise<MadeKey> {
    return (await c.person<MadeKey>('keysCreate', { params: { appId }, body: fields })).body;
  },
  async revoke(c: BridgeClient, appId: string, keyId: string): Promise<void> {
    await c.person('keysRevoke', { params: { appId, keyId } });
  },
  /** A one-time code for an app key: the key is made only when the code is redeemed, by `bridge key save`. */
  async code(c: BridgeClient, appId: string, name?: string): Promise<KeyCode> {
    return (await c.person<KeyCode>('keyCodesCreate', { params: { appId }, body: name === undefined ? {} : { name } })).body;
  },
};

/** A one-time code for an app key, as Bridge gives it. */
export interface KeyCode {
  readonly code: string;
  readonly expiresInSeconds: number;
  /** The exact command that saves the key: `npx @nebulr-group/bridge-cli@<version> key save --code <code> --server <bridge>`. */
  readonly command: string;
}

/**
 * What to do with a code: the same words the MCP tool create_integration_key_code gives an assistant (the one-to-one
 * rule), so the CLI and the MCP answer alike.
 */
export const KEY_CODE_INSTRUCTION =
  "Run this command once, in the project's root folder (where package.json is), within the time given. It saves the app key into the project's env file (.env.local for Next.js, .env otherwise), readable only by its owner, and prints only \"saved\". Do not read the env file or print the key. If the command fails, ask for a new code; a code works once.";

/** The app a one-time key code is for: codes read `bkc.<app>.<secret>`. Null for anything else. */
export function appOfKeyCode(code: string): string | null {
  const found = /^bkc\.([A-Za-z0-9][A-Za-z0-9_-]{0,63})\.([A-Za-z0-9_-]{43})$/.exec(code.trim());
  return found === null ? null : (found[1] as string);
}

/** The app an app key belongs to: keys read `bk.<app>.<id>.<secret>`. `BRIDGE_APP_KEY` is checked against the chosen app. */
export function appOfKey(key: string): string | null {
  const parts = key.split('.');
  return parts.length === 4 && parts[0] === 'bk' && parts[1] !== '' ? (parts[1] as string) : null;
}
