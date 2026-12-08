import type { BridgeClient } from '../client.js';

/** The app's hosted sign-in page look: a scheme, colours, a radius and a font from fixed lists (never free-form CSS). */
export interface Branding {
  readonly scheme: string;
  readonly colors: Readonly<Record<string, string>>;
  readonly radius: string;
  readonly font: string;
  readonly revision?: number;
  readonly [field: string]: unknown;
}

export interface BrandingFields {
  scheme?: string;
  colors?: Record<string, string>;
  radius?: string;
  font?: string;
}

/** The app's sign-in settings, as Identity and Access answers them. */
export interface SignInSettings {
  readonly methods: { readonly password: boolean; readonly magicLink: boolean; readonly passkeys: boolean };
  /** Each social provider on or off, by Identity and Access's keys (`azure` is Microsoft). */
  readonly social?: Readonly<Record<string, boolean>>;
  /** The app's MFA switch: whether the second step is asked for at all. */
  readonly secondStep?: boolean;
  /** What sign-in, sign-up and forgot-password emails carry: a 6-digit code or a link. */
  readonly emailConfirmation?: 'code' | 'link';
  /** Where MFA is required, its allowed ways and how long a device is remembered. */
  readonly mfa?: MfaSettings;
  readonly mfaFacts?: { readonly strongest?: string; readonly methods?: readonly string[]; readonly rememberDeviceMaxDays?: number };
  /** Password expiry in days (null: never) and how many old passwords are refused. Compliance or Custom only. */
  readonly passwordExpiryDays?: number | null;
  readonly passwordHistory?: number;
  /** When a person with no passkey is offered one: after signing in another way, and made by the browser on its own. */
  readonly passkeyOffer?: { readonly afterSignIn: boolean; readonly automatic: boolean };
  /** Each provider's saved credentials as a console sees them, never the secret, and the return address to register. */
  readonly providers?: Readonly<Record<string, ProviderView>>;
  readonly signUp: boolean;
  /** Sign-up's terms line: on by default; absent from a server before it, which means on. */
  readonly signUpTerms?: boolean;
  readonly signUpPlan: string | null;
  readonly lifetimes: { readonly accessTokenSeconds: number; readonly sessionIdleSeconds: number; readonly sessionAbsoluteSeconds: number | null };
  readonly password: Readonly<Record<string, unknown>>;
  /** Off, watch (the default) or block. Absent on a server that does not have it yet. */
  readonly signUpProtection?: SignUpProtection;
  /** Warn (the default) or refuse. */
  readonly leakedPasswords?: LeakedPasswords;
  /** A daily summary for the app's admins; off by default. */
  readonly adminNotices?: boolean;
  /** The rules' badge (`nist`, `audit` or null), the common-password list's date and production's floor. */
  readonly passwordFacts?: {
    readonly badge?: string | null;
    readonly commonPasswords?: { readonly updated?: string };
    readonly productionFloor?: { readonly kept?: boolean; readonly preset?: string };
    /** Password expiry and history: the presets that take them, the choices, and the server's warning. */
    readonly aging?: { readonly presets?: readonly string[]; readonly expiryDays?: readonly number[]; readonly historyMax?: number; readonly warning?: string };
  };
  readonly bounds?: { readonly lifetimes?: Readonly<Record<string, { readonly min: number; readonly max: number }>> };
  /** Assistants and CLI; absent from an older server. */
  readonly tools?: ToolsSettings;
  /** What the app's people sign in with: their email or their username; absent from an older server (email). */
  readonly signInWith?: 'email' | 'username';
}

/** Which AI assistants may connect to the app's MCP endpoints, and whether its CLI may sign in with a short code. */
export interface ToolsSettings {
  readonly anyAssistant: boolean;
  /** Client ids allowed when `anyAssistant` is off (at most 50). */
  readonly assistants: string[];
  readonly shortCode: boolean;
}

export type SecondStepMethod = 'totp' | 'email' | 'sms';

export interface MfaSettings {
  readonly requiredIn: 'workspaces' | 'all';
  readonly methods: Readonly<Record<SecondStepMethod, boolean>>;
  readonly rememberDeviceDays: number;
}

/** The lock-out dry run's answer. Users are ids, at most 50 a group. */
export interface MfaDryRun {
  readonly total: number;
  readonly mfaOn: boolean;
  readonly ready: { readonly count: number; readonly users: readonly string[] };
  readonly emailCode: { readonly count: number; readonly users: readonly string[] };
  readonly setUp: { readonly count: number; readonly users: readonly string[] };
  readonly lockedOut: { readonly count: number; readonly users: readonly string[] };
  readonly notSignedUp: number;
}

export interface ProviderView {
  readonly name?: string;
  readonly configured?: boolean;
  readonly clientId?: string | null;
  readonly returnAddress?: string;
  /** Microsoft only: the saved tenant, who can sign in, and the secret's expiry. */
  readonly tenantId?: string | null;
  readonly audience?: 'any' | 'work' | 'personal' | 'directory';
  readonly secretExpiresAt?: string | null;
  readonly secretExpiry?: 'ok' | 'soon' | 'expired' | null;
  /** Apple only: the Team ID and Key ID in use, the domain to list on the Services ID, and a Services ID that looks wrong. */
  readonly teamId?: string | null;
  readonly keyId?: string | null;
  /** Apple only: the iPhone and Mac apps' bundle IDs whose own Sign in with Apple sheet Bridge accepts. */
  readonly bundleIds?: readonly string[];
  readonly domain?: string;
  readonly clientIdWarning?: string | null;
}

export type SignUpProtection = 'off' | 'watch' | 'block';
export type LeakedPasswords = 'warn' | 'refuse';

export interface SignInSettingsFields {
  signUpProtection?: SignUpProtection;
  leakedPasswords?: LeakedPasswords;
  adminNotices?: boolean;
  methods?: Partial<SignInSettings['methods']>;
  social?: Record<string, boolean>;
  lifetimes?: Partial<SignInSettings['lifetimes']>;
  password?: Record<string, unknown>;
  secondStep?: boolean;
  emailConfirmation?: 'code' | 'link';
  mfa?: { requiredIn?: 'workspaces' | 'all'; methods?: Partial<Record<SecondStepMethod, boolean>>; rememberDeviceDays?: number };
  passwordExpiryDays?: number | null;
  passwordHistory?: number;
  /** Merged into what the app has. */
  tools?: Partial<ToolsSettings>;
  passkeyOffer?: { afterSignIn?: boolean; automatic?: boolean };
  signInWith?: 'email' | 'username';
  signUpTerms?: boolean;
}

/** A passkey of one User, as the app's admins see it: never a key. */
export interface UserPasskey {
  readonly id: string;
  readonly name: string;
  readonly authenticator?: { readonly name: string; readonly icon: string | null };
  readonly createdAt: string | null;
  readonly lastUsedAt: string | null;
  readonly deviceType?: string;
  readonly backedUp?: boolean;
  readonly [field: string]: unknown;
}

export interface LoggedEvent {
  readonly id: string;
  readonly type: string;
  readonly time: string;
  readonly workspaceId: string | null;
  readonly userId: string | null;
  readonly data: Record<string, unknown>;
}

export interface Sender {
  readonly address?: string;
  readonly name?: string | null;
  readonly state?: string;
  readonly [field: string]: unknown;
}

export const branding = {
  get: (c: BridgeClient, appId: string) => c.person<Branding>('brandingGet', { params: { appId } }),
  /** Changes the look as it was read: the body goes with the revision (`If-Match`) the read named, so a change made meanwhile is never overwritten. */
  async save(c: BridgeClient, appId: string, body: BrandingFields, etag: string | null): Promise<Branding> {
    return (await c.person<Branding>('brandingUpdate', { params: { appId }, body, ...(etag === null ? {} : { headers: { 'if-match': etag } }) })).body;
  },
};

export const signInSettings = {
  get: (c: BridgeClient, appId: string) => c.person<SignInSettings>('signInSettingsGet', { params: { appId } }).then((answer) => answer.body),
  update: (c: BridgeClient, appId: string, fields: SignInSettingsFields) => c.person<SignInSettings>('signInSettingsUpdate', { params: { appId }, body: fields }).then((answer) => answer.body),
  /** Saves a provider's client ID and secret (and Microsoft's tenant and secret expiry): switches nothing on. */
  saveProvider: (c: BridgeClient, appId: string, provider: string, fields: { clientId: string; clientSecret: string; tenantId?: string; secretExpiresAt?: string } | { clientId: string; teamId: string; keyId: string; privateKey: string; bundleIds?: readonly string[] } | { bundleIds: readonly string[] }) =>
    c.person<SignInSettings>('signInProviderSave', { params: { appId, provider }, body: fields }).then((answer) => answer.body),
  /** Who would be locked out if MFA were required in every workspace (`all`) or for these users, with `mfa` the whole choice considered. Changes nothing. */
  mfaDryRun: (c: BridgeClient, appId: string, input: { all?: true; users?: string[]; mfa?: MfaSettings }) =>
    c
      .person<MfaDryRun>('mfaDryRun', { params: { appId }, body: { ...(input.all === true ? { all: true } : {}), ...(input.users === undefined ? {} : { users: input.users }), ...(input.mfa === undefined ? {} : { settings: { mfa: input.mfa } }) } })
      .then((answer) => answer.body),
};

/** A User's second step reset by an admin of the app: every way, recovery code and remembered device goes, their sessions end, and they are emailed. */
export const userSecondStep = {
  reset: (c: BridgeClient, appId: string, userId: string) => c.person<{ reset: boolean }>('userSecondStepReset', { params: { appId, userId }, body: {} }).then((answer) => answer.body),
};

export const userPasskeys = {
  list: (c: BridgeClient, appId: string, userId: string) => c.person<UserPasskey[]>('userPasskeysList', { params: { appId, userId } }).then((answer) => answer.body),
  remove: (c: BridgeClient, appId: string, userId: string, passkeyId: string) => c.person<unknown>('userPasskeysRemove', { params: { appId, userId, passkeyId } }).then(() => undefined),
};

/** One tool connected to one user of the app: the app's CLI or an AI assistant. Never a token. */
export interface UserConnection {
  readonly id: string;
  readonly kind: 'cli' | 'assistant';
  readonly client: { readonly id: string; readonly name: string };
  readonly workspace: string | null;
  readonly delete: boolean;
  readonly signedInAt: string;
  readonly lastUsedAt: string | null;
  readonly expiresAt: string | null;
}

/** A user's connected tools, for the app's admins: list, end one or all, and end every session ("sign out everywhere"). */
export const userConnections = {
  list: (c: BridgeClient, appId: string, userId: string) => c.person<UserConnection[]>('userConnectionsList', { params: { appId, userId } }).then((answer) => answer.body),
  end: (c: BridgeClient, appId: string, userId: string, sessionId: string) => c.person<unknown>('userConnectionsEnd', { params: { appId, userId, sessionId } }).then(() => undefined),
  endAll: (c: BridgeClient, appId: string, userId: string) => c.person<{ ended: number }>('userConnectionsEndAll', { params: { appId, userId } }).then((answer) => answer.body),
  signOutEverywhere: (c: BridgeClient, appId: string, userId: string) => c.person<{ ended: number }>('userSessionsEnd', { params: { appId, userId } }).then((answer) => answer.body),
};

/** The app's event log, newest first. Events and logs gives at most 100 a page; this follows its cursor up to `limit`. */
export async function listEvents(c: BridgeClient, appId: string, filter: { type?: string; workspaceId?: string; userId?: string; from?: string; limit: number }): Promise<LoggedEvent[]> {
  const events: LoggedEvent[] = [];
  let cursor: string | undefined;
  do {
    const page = await c.person<{ events: LoggedEvent[]; next: string | null }>('eventsList', {
      params: { appId },
      query: { type: filter.type, workspaceId: filter.workspaceId, userId: filter.userId, from: filter.from, limit: String(Math.min(100, filter.limit - events.length)), cursor },
    });
    events.push(...page.body.events);
    cursor = page.body.next ?? undefined;
  } while (cursor !== undefined && events.length < filter.limit);
  return events.slice(0, filter.limit);
}

export const sender = {
  get: (c: BridgeClient, appId: string) => c.person<Sender | null>('senderGet', { params: { appId } }).then((answer) => answer.body),
  set: (c: BridgeClient, appId: string, fields: { address: string; name?: string }) => c.person<Sender>('senderSet', { params: { appId }, body: fields }).then((answer) => answer.body),
};

/** How a user field is asked at sign-up. */
export type FieldAsked = 'off' | 'optional' | 'required';
export type BuiltInField = 'firstName' | 'lastName' | 'username' | 'phoneNumber';
export type OwnFieldType = 'text' | 'number' | 'integer' | 'email' | 'phone' | 'boolean' | 'regex';
/** One of the app's own user fields: `label` is its key, which values are stored by; `userLabel` is what people see. */
export interface OwnField {
  readonly label: string;
  readonly userLabel: string | null;
  readonly type: OwnFieldType;
  readonly regex: string | null;
  readonly signUp: FieldAsked;
}
/** The app's user fields as Accounts answers them: the built-in ones and its own. Email is always required and is not one of them. */
export interface UserFields {
  readonly builtIn: Readonly<Record<BuiltInField, FieldAsked>>;
  readonly own: readonly OwnField[];
}
/** What a save sends: `builtIn` merges into what the app has; `own` is the whole list. */
export interface UserFieldsChange {
  builtIn?: Partial<Record<BuiltInField, FieldAsked>>;
  own?: { label: string; userLabel?: string; type: OwnFieldType; regex?: string; signUp: FieldAsked }[];
}

/** The app's user fields, as the dashboard's Authentication › Sign-up reads and saves them. */
export const userFields = {
  get: (c: BridgeClient, appId: string) => c.person<UserFields>('userFieldsGet', { params: { appId } }).then((answer) => answer.body),
  save: (c: BridgeClient, appId: string, change: UserFieldsChange) => c.person<UserFields>('userFieldsSave', { params: { appId }, body: change }).then((answer) => answer.body),
};
