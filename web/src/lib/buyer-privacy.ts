// Private mode for buyers. A request with `X-Merx-Private: 1` is answered without any AI model and without optional
// third-party lookups, and the call is left off every public record Merx keeps: the sales board, the activity feed and
// MerxRegistry. The USDG payment itself is still a public transfer, so this hides what a buyer asked and which skill
// they used, not that they paid.
//
// The transaction of a private call is remembered only as a keyed hash, so it cannot be reported to /api/sales later,
// and so a copy of the store would not list which payments were private.

import { createHash, createHmac } from "node:crypto";
import type { LiveContext } from "./live/skills.ts";
import { readJson, updateDoc } from "./store.ts";

export const PRIVATE_HEADER = "x-merx-private";
const DAY_MS = 86_400_000;

/** Whether the buyer asked for private mode. Only the exact value "1" counts, so a typo never switches it on by accident. */
export const wantsPrivate = (request: Request) => request.headers.get(PRIVATE_HEADER)?.trim() === "1";

/** The skill context for a private call: no AI model, no Priors lookup, and no other optional lookups. */
export const privateContext = (ctx: LiveContext): LiveContext => ({ ...ctx, ai: null, credit: async () => null, private: true });

/** Copies a response with a header saying private mode was applied. */
export function markResponsePrivate(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Merx-Private", "on");
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function callKey(tx: string): string {
  const secret = process.env.MERX_STEALTH_SECRET?.trim();
  const value = tx.trim().toLowerCase();
  return secret ? createHmac("sha256", secret).update(value).digest("hex") : createHash("sha256").update(`merx-private-call:${value}`).digest("hex");
}

// Spread over 256 documents by the first byte of the key, so each one stays small to read and rewrite.
const bucket = (key: string) => `private/buyer-calls/${key.slice(0, 2)}.json`;
const COUNT_DOC = "private/buyer-calls/count.json";
const KEEP_DAYS = 90;

type Bucket = { keys: string[] };

/** Remembers a private call's transaction and counts it once for the day. No skill, buyer or amount is stored. */
export async function markPrivateCall(tx: string, now = Date.now()) {
  const key = callKey(tx);
  let added = false;
  await updateDoc<Bucket>(bucket(key), { keys: [] }, (doc) => {
    if (doc.keys.includes(key)) return null;
    added = true;
    return { keys: [...doc.keys, key] };
  });
  if (!added) return;
  const day = new Date(now).toISOString().slice(0, 10);
  const cutoff = new Date(now - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10);
  await updateDoc<Record<string, number>>(COUNT_DOC, {}, (counts) => {
    const next: Record<string, number> = {};
    for (const [d, n] of Object.entries(counts)) if (d >= cutoff) next[d] = n;
    next[day] = (next[day] ?? 0) + 1;
    return next;
  });
}

export async function isPrivateCall(tx: string): Promise<boolean> {
  const key = callKey(tx);
  return (await readJson<Bucket>(bucket(key), { keys: [] })).keys.includes(key);
}

/** Private calls over the last `days` days, as one number: the only figure Merx publishes about them. */
export async function privateCallCount(days = 30, now = Date.now()): Promise<number> {
  const from = new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const counts = await readJson<Record<string, number>>(COUNT_DOC, {});
  return Object.entries(counts).reduce((t, [d, n]) => (d >= from ? t + n : t), 0);
}
