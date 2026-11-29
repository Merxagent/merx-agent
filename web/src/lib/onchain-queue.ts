// The list of settled public calls waiting to be written to MerxRegistry. Kept in its own module so the sales ledger
// can add to it without loading the chain runtime.

export const ONCHAIN_QUEUE_DOC = "onchain/queue.json";

export interface QueuedCall {
  /** The sale id (`tx:logIndex`), so a call is never recorded twice. */
  id: string;
  skill: string;
  payer: string;
  payTo: string;
  /** USDG, as a decimal string. */
  amount: string;
  tx: string;
}

export interface OnchainQueue {
  calls: QueuedCall[];
}
