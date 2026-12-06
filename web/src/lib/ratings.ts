// Ratings that only paying buyers can leave. A rating names a settlement transaction; it is accepted only when that
// transaction moved the skill's exact price in USDG from the signer to Merx Agent's pay-to address.

import { decodeEventLog, erc20Abi, getAddress, isHex, type Address, type Hex, type PublicClient } from "viem";
import { skillByKey } from "./data.ts";
import { cleanComment, ratingMessage } from "./rating-message.ts";
import { readJson, updateDoc } from "./store.ts";
import { keySigner, signedBy } from "./wallet-signature.ts";

export { cleanComment, MAX_COMMENT, ratingMessage } from "./rating-message.ts";
const KEEP_PER_AGENT = 500;
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";

export interface Rating {
  skill: string;
  tx: Hex;
  score: number;
  comment: string;
  rater: Address;
  at: number;
}

export interface RatingInput {
  skill: string;
  tx: string;
  score: number;
  comment?: string;
  signature: string;
}

export const ratingsPath = (agentId: string) => `ratings/${agentId}.json`;

/** Reads the receipt; verifyMessage, when given, also accepts ratings signed by a contract wallet (EIP-1271). */
type Reader = Pick<PublicClient, "getTransactionReceipt"> & Partial<Pick<PublicClient, "verifyMessage">>;

export async function verifyRating(input: RatingInput, payTo: Address | null, client: Reader): Promise<{ ok: true; rating: Rating } | { ok: false; error: string }> {
  const skill = skillByKey[input.skill];
  if (!skill) return { ok: false, error: "unknown_skill" };
  if (!payTo) return { ok: false, error: "payments_not_configured" };
  if (!Number.isInteger(input.score) || input.score < 1 || input.score > 5) return { ok: false, error: "score must be a whole number from 1 to 5" };
  if (typeof input.tx !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(input.tx)) return { ok: false, error: "tx must be a transaction hash" };
  if (typeof input.signature !== "string" || !isHex(input.signature)) return { ok: false, error: "signature is required" };
  const comment = cleanComment(input.comment);

  const message = ratingMessage({ ...input, comment });
  const signature = input.signature as Hex;
  const key = await keySigner(message, signature);

  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: input.tx as Hex });
  } catch {
    return { ok: false, error: "transaction_not_found" };
  }
  if (receipt.status !== "success") return { ok: false, error: "transaction_failed" };

  const price = BigInt(Math.round(skill.price.amount * 1e6));
  // Who paid this skill's price to Merx in this transaction.
  const payers = new Set<Address>();
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== USDG.toLowerCase()) continue;
    try {
      const e = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
      if (e.eventName === "Transfer" && getAddress(e.args.to) === getAddress(payTo) && e.args.value === price) payers.add(getAddress(e.args.from));
    } catch {
      // Not a Transfer.
    }
  }
  // The rater is the payer who signed: with a key, or as a contract wallet such as an ERC-6551 token-bound account.
  let rater: Address | null = key && payers.has(key) ? key : null;
  if (!rater && client.verifyMessage) {
    const verifier = { verifyMessage: client.verifyMessage.bind(client) };
    for (const payer of payers) {
      if (await signedBy(payer, message, signature, verifier)) {
        rater = payer;
        break;
      }
    }
  }
  if (!rater) return { ok: false, error: key || payers.size ? "no_matching_payment" : "invalid_signature" };

  return { ok: true, rating: { skill: input.skill, tx: input.tx.toLowerCase() as Hex, score: input.score, comment, rater, at: Date.now() } };
}

/** Stores a verified rating. One rating per transaction; the same buyer may revise it. */
export async function saveRating(rating: Rating): Promise<{ ok: true } | { ok: false; error: string }> {
  const agentId = rating.skill.split("/")[0];
  let error: string | null = null;
  await updateDoc<{ ratings: Rating[] }>(ratingsPath(agentId), { ratings: [] }, (doc) => {
    const existing = doc.ratings.find((r) => r.tx === rating.tx);
    if (existing && existing.rater !== rating.rater) {
      error = "already_rated";
      return null;
    }
    doc.ratings = [rating, ...doc.ratings.filter((r) => r.tx !== rating.tx)].slice(0, KEEP_PER_AGENT);
    return doc;
  });
  return error ? { ok: false, error } : { ok: true };
}

export interface RatingSummary {
  count: number;
  average: number | null;
  recent: Rating[];
}

export async function ratingSummary(agentId: string): Promise<RatingSummary> {
  const { ratings } = await readJson<{ ratings: Rating[] }>(ratingsPath(agentId), { ratings: [] });
  const count = ratings.length;
  const average = count ? Math.round((ratings.reduce((s, r) => s + r.score, 0) / count) * 10) / 10 : null;
  return { count, average, recent: ratings.slice(0, 5) };
}

/** Average score for one skill, or null before its first rating. */
export async function skillRating(key: string): Promise<{ average: number; count: number } | null> {
  const { ratings } = await readJson<{ ratings: Rating[] }>(ratingsPath(key.split("/")[0]), { ratings: [] });
  const own = ratings.filter((r) => r.skill === key);
  if (!own.length) return null;
  return { average: Math.round((own.reduce((s, r) => s + r.score, 0) / own.length) * 10) / 10, count: own.length };
}
