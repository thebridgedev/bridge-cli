import type { BridgeClient } from '../client.js';
import { CliError } from '../core/errors.js';

/**
 * An app's own traffic limit: requests per minute for the whole app. Without one, the app has its owner
 * workspace's Bridge plan's (the usage cap `requests.per_minute`), else Bridge's default. Only Bridge's operators read and
 * change them: Bridge answers anyone else 404 (or 403 without the privilege).
 */

/** An app a workspace owns, with its own traffic limit (null: the plan's). */
export interface OperatorApp {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly owner: { readonly workspace: string } | null;
  readonly trafficLimit: number | null;
}

/** The highest limit Bridge takes. */
export const MAX_TRAFFIC_LIMIT = 10_000_000;

export const NOT_AN_OPERATOR = "Only Bridge's operators can change traffic limits.";

/** A limit as typed ("25000", "25,000", "25_000") as a whole number from 1 to 10,000,000. */
export function checkPerMinute(typed: string): number {
  const plain = typed.trim().replace(/[,_]/g, '');
  const value = /^\d+$/.test(plain) ? Number(plain) : Number.NaN;
  if (!Number.isInteger(value) || value < 1 || value > MAX_TRAFFIC_LIMIT) {
    throw new CliError('invalid', `The traffic limit is a whole number of requests per minute, from 1 to 10,000,000: ${typed}`);
  }
  return value;
}

/** Bridge's 404 or 403 on an operators' route, said as what it means for someone who is not one of Bridge's operators. */
function operatorsOnly<T>(work: Promise<T>, appId?: string): Promise<T> {
  return work.catch((error: unknown) => {
    if (error instanceof CliError && (error.status === 404 || error.status === 403)) {
      throw new CliError(error.status === 403 ? 'forbidden' : 'not-found', NOT_AN_OPERATOR, {
        status: error.status,
        hint: appId === undefined ? "Sign in as a Member of Bridge's operators' workspace." : `Signed in as one of Bridge's operators? Then check the app id: ${appId}.`,
      });
    }
    throw error;
  });
}

export const trafficLimits = {
  /** The apps the workspace owns, with their own limits. */
  async list(c: BridgeClient, workspaceId: string): Promise<OperatorApp[]> {
    return operatorsOnly(c.person<OperatorApp[]>('operatorWorkspaceApps', { params: { ownerWorkspace: workspaceId } })).then((answer) => answer.body);
  },
  /** Sets the app's own limit. */
  async set(c: BridgeClient, appId: string, perMinute: number): Promise<OperatorApp> {
    return operatorsOnly(c.person<OperatorApp>('trafficLimitSet', { params: { appId }, body: { perMinute } }), appId).then((answer) => answer.body);
  },
  /** Clears the app's own limit: the plan's applies again. */
  async clear(c: BridgeClient, appId: string): Promise<OperatorApp> {
    return operatorsOnly(c.person<OperatorApp>('trafficLimitClear', { params: { appId } }), appId).then((answer) => answer.body);
  },
};
