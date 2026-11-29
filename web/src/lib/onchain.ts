// Writes the market's public record to the chain, from the health job every 10 minutes:
//   * settled public calls and listings go to MerxRegistry (contracts/src/MerxRegistry.sol, verified on Sourcify);
//   * private-sale announcements go to the standard ERC-5564 Announcer, so sellers and any stealth-address wallet can
//     find their payments without relying on Merx's server.
// The relayer pays the gas. Nothing here is on the path of a payment: if it fails, it is retried on the next run.

import { getAddress, isAddress, keccak256, parseAbi, parseUnits, stringToHex, toBytes, type Address, type Hex } from "viem";
import { LISTINGS_DOC, type Listing } from "./listings.ts";
import { getRuntime, liveStatus, LOW_GAS_SETTLEMENTS, settlementReady, settlementsLeft } from "./live/runtime.ts";
import { ONCHAIN_QUEUE_DOC, type OnchainQueue } from "./onchain-queue.ts";
import { listAnnouncements, markAnnouncedOnchain } from "./private-sales.ts";
import { salesPath, type Sale } from "./sales.ts";
import { readJson, updateDoc } from "./store.ts";

export const MERX_REGISTRY: Address = getAddress(
  process.env.MERX_REGISTRY_ADDRESS?.trim() && isAddress(process.env.MERX_REGISTRY_ADDRESS.trim())
    ? process.env.MERX_REGISTRY_ADDRESS.trim()
    : "0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8",
);
/** The ERC-5564 Announcer singleton, already deployed on Robinhood Chain. */
export const ERC5564_ANNOUNCER: Address = "0x55649E01B5Df198D18D95b5cc5051630cfD45564";

const REGISTRY_ABI = parseAbi([
  "function recordListing(bytes32 listingId, address listingOwner, uint256 priceUnits, string endpoint)",
  "function recordRemoval(bytes32 listingId)",
  "function recordCalls(bytes32[] skills, address[] payers, address[] payTos, uint256[] amounts, bytes32[] paymentTxs)",
]);
const ANNOUNCER_ABI = parseAbi(["function announce(uint256 schemeId, address stealthAddress, bytes ephemeralPubKey, bytes metadata)"]);

const LISTINGS_STATE = "onchain/listings.json";
const BACKFILL_DOC = "onchain/backfill.json";
const BATCH = 40;
const MAX_TX_PER_RUN = 8;

/** A short id as readable bytes32 text ("warden/injection-scan"); longer ids are hashed. */
export function idToBytes32(id: string): Hex {
  return toBytes(id).length <= 32 ? stringToHex(id, { size: 32 }) : keccak256(toBytes(id));
}

async function backfillOnce() {
  const state = await readJson<{ done?: boolean }>(BACKFILL_DOC, {});
  if (state.done) return;
  const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
  const payTos = new Set([liveStatus().payTo, ...listings.map((l) => l.payTo)].filter((a): a is Address => !!a).map((a) => a.toLowerCase()));
  const sales = (await Promise.all([...payTos].map((p) => readJson<{ sales: Sale[] }>(salesPath(p), { sales: [] }).then((d) => d.sales.map((s) => ({ s, payTo: p })))))).flat();
  await updateDoc<OnchainQueue>(ONCHAIN_QUEUE_DOC, { calls: [] }, (q) => {
    const seen = new Set(q.calls.map((c) => c.id));
    const old = sales.filter(({ s }) => !seen.has(s.id)).sort((a, b) => a.s.at - b.s.at);
    return { calls: [...old.map(({ s, payTo }) => ({ id: s.id, skill: s.skill, payer: s.payer, payTo, amount: s.amount, tx: s.tx })), ...q.calls] };
  });
  await updateDoc<{ done?: boolean }>(BACKFILL_DOC, {}, () => ({ done: true }));
}

export interface SyncResult {
  calls: number;
  listings: number;
  removals: number;
  announcements: number;
  skipped?: string;
  errors: string[];
}

export async function syncOnchain(): Promise<SyncResult> {
  const result: SyncResult = { calls: 0, listings: 0, removals: 0, announcements: 0, errors: [] };
  const { client, relayer } = getRuntime();
  if (!relayer) return { ...result, skipped: "no_relayer" };
  // Settlement comes first: never spend the gas buyers' payments depend on.
  const gas = await settlementReady().catch(() => ({ ready: false, relayerWei: null }));
  if (!gas.ready || (settlementsLeft(gas.relayerWei) ?? 0) < LOW_GAS_SETTLEMENTS) return { ...result, skipped: "low_gas" };

  let sent = 0;
  const send = async (label: string, write: () => Promise<Hex>): Promise<Hex | null> => {
    if (sent >= MAX_TX_PER_RUN) return null;
    sent++;
    try {
      const hash = await write();
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 60_000 });
      if (receipt.status !== "success") throw new Error("reverted");
      return hash;
    } catch (e) {
      result.errors.push(`${label}: ${(e as Error).message.slice(0, 120)}`);
      return null;
    }
  };
  const account = relayer.account;

  // 0. Once: queue the sales recorded before the registry existed, so its history is complete.
  await backfillOnce();

  // 1. Settled public calls, in batches.
  const queue = await readJson<OnchainQueue>(ONCHAIN_QUEUE_DOC, { calls: [] });
  for (let i = 0; i < queue.calls.length; i += BATCH) {
    const batch = queue.calls.slice(i, i + BATCH);
    const hash = await send("calls", () =>
      relayer.writeContract({
        account,
        chain: relayer.chain,
        address: MERX_REGISTRY,
        abi: REGISTRY_ABI,
        functionName: "recordCalls",
        args: [
          batch.map((c) => idToBytes32(c.skill)),
          batch.map((c) => getAddress(c.payer)),
          batch.map((c) => getAddress(c.payTo)),
          batch.map((c) => parseUnits(c.amount, 6)),
          batch.map((c) => c.tx as Hex),
        ],
      }),
    );
    if (!hash) break;
    const done = new Set(batch.map((c) => c.id));
    await updateDoc<OnchainQueue>(ONCHAIN_QUEUE_DOC, { calls: [] }, (q) => ({ calls: q.calls.filter((c) => !done.has(c.id)) }));
    result.calls += batch.length;
  }

  // 2. Listings that appeared or disappeared since the last run.
  const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
  const recorded = await readJson<Record<string, true>>(LISTINGS_STATE, {});
  for (const l of listings.filter((x) => !recorded[x.id])) {
    const hash = await send(`listing ${l.id}`, () =>
      relayer.writeContract({
        account,
        chain: relayer.chain,
        address: MERX_REGISTRY,
        abi: REGISTRY_ABI,
        functionName: "recordListing",
        args: [idToBytes32(l.id), getAddress(l.payTo), parseUnits(l.price, 6), l.endpoint],
      }),
    );
    if (!hash) break;
    await updateDoc<Record<string, true>>(LISTINGS_STATE, {}, (s) => ({ ...s, [l.id]: true }));
    result.listings++;
  }
  const live = new Set(listings.map((l) => l.id));
  for (const id of Object.keys(recorded).filter((x) => !live.has(x))) {
    const hash = await send(`removal ${id}`, () =>
      relayer.writeContract({ account, chain: relayer.chain, address: MERX_REGISTRY, abi: REGISTRY_ABI, functionName: "recordRemoval", args: [idToBytes32(id)] }),
    );
    if (!hash) break;
    await updateDoc<Record<string, true>>(LISTINGS_STATE, {}, (s) => {
      const next = { ...s };
      delete next[id];
      return next;
    });
    result.removals++;
  }

  // 3. Private-sale announcements for settled payments, through the ERC-5564 Announcer. The metadata is the view tag.
  const pending = (await listAnnouncements()).filter((a) => a.transaction && !a.onchainTx);
  for (const a of pending) {
    const hash = await send(`announce ${a.stealthAddress}`, () =>
      relayer.writeContract({
        account,
        chain: relayer.chain,
        address: ERC5564_ANNOUNCER,
        abi: ANNOUNCER_ABI,
        functionName: "announce",
        args: [BigInt(1), getAddress(a.stealthAddress), a.ephemeralPublicKey, `0x${a.viewTag.toString(16).padStart(2, "0")}`],
      }),
    );
    if (!hash) break;
    await markAnnouncedOnchain(a.stealthAddress, hash);
    result.announcements++;
  }
  return result;
}
