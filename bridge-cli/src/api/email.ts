import type { BridgeClient } from '../client.js';

/** An email Bridge sent for the app, as Communication answers it: never its content. */
export interface Delivery {
  readonly id: string;
  readonly to: string;
  readonly subject: string;
  readonly template: string;
  readonly state: string;
  readonly reason: string | null;
  /** The reason as one plain sentence, from Communication: the same words the dashboard shows. */
  readonly explained: string | null;
  readonly from: { readonly name: string; readonly address: string };
  readonly language: string;
  readonly events: readonly { readonly state: string; readonly at: string }[];
  readonly createdAt: string;
}

export const deliveries = {
  list: (c: BridgeClient, appId: string, filter: { to?: string; problems?: boolean; limit: number }) =>
    c.person<Delivery[]>('deliveriesList', { params: { appId }, query: { to: filter.to, problems: filter.problems === true ? 'true' : undefined, limit: String(filter.limit) } }).then((answer) => answer.body),
};

export const suppressions = {
  lift: (c: BridgeClient, appId: string, address: string) => c.person<{ lifted: string }>('suppressionLift', { params: { appId, address } }).then((answer) => answer.body),
};
