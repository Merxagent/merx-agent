import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, erc20Abi, pad, toEventSelector, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ratingMessage, ratingSummary, saveRating, verifyRating } from "./ratings.ts";
import { resetMemoryStore } from "./store.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const PAY_TO = "0x2fd96C03DFb3db7A2486276Dd4b19999487295a0" as const;
const TX = ("0x" + "ab".repeat(32)) as Hex;
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");

function client(from: string, to: string, value: bigint, status: "success" | "reverted" = "success") {
  return {
    getTransactionReceipt: async () => ({
      status,
      logs: [{ address: USDG, topics: [TRANSFER, pad(from as Hex), pad(to as Hex)], data: encodeAbiParameters([{ type: "uint256" }], [value]) }],
    }),
  } as never;
}

async function signed(account: ReturnType<typeof privateKeyToAccount>, score = 5, comment = "fast and accurate", skill = "warden/injection-scan", tx: string = TX) {
  const signature = await account.signMessage({ message: ratingMessage({ skill, tx, score, comment }) });
  return { skill, tx, score, comment, signature };
}

describe("ratings", () => {
  it("accepts a rating backed by the buyer's own payment at the skill price", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const r = await verifyRating(await signed(buyer), PAY_TO, client(buyer.address, PAY_TO, 2000n));
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.rating.rater, buyer.address);
  });

  it("rejects ratings without a matching payment", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const input = await signed(buyer);
    assert.deepEqual(await verifyRating(input, PAY_TO, client(other.address, PAY_TO, 2000n)), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifyRating(input, PAY_TO, client(buyer.address, other.address, 2000n)), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifyRating(input, PAY_TO, client(buyer.address, PAY_TO, 1999n)), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifyRating(input, PAY_TO, client(buyer.address, PAY_TO, 2000n, "reverted")), { ok: false, error: "transaction_failed" });
  });

  it("rejects tampered scores and comments, bad input and unknown skills", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const c = client(buyer.address, PAY_TO, 2000n);
    const input = await signed(buyer, 2, "slow");
    assert.deepEqual(await verifyRating({ ...input, score: 5 }, PAY_TO, c), { ok: false, error: "no_matching_payment" });
    assert.equal((await verifyRating({ ...input, score: 6 }, PAY_TO, c)).ok, false);
    assert.equal((await verifyRating({ ...input, skill: "nope/none" }, PAY_TO, c)).ok, false);
    assert.equal((await verifyRating({ ...input, tx: "0x123" }, PAY_TO, c)).ok, false);
    assert.equal((await verifyRating(input, null, c)).ok, false);
  });

  it("keeps one rating per transaction and summarizes per agent", async () => {
    resetMemoryStore();
    const a = privateKeyToAccount(generatePrivateKey());
    const b = privateKeyToAccount(generatePrivateKey());
    const base = { skill: "warden/injection-scan", comment: "", at: 1 } as const;
    assert.deepEqual(await saveRating({ ...base, tx: TX, score: 4, rater: a.address }), { ok: true });
    assert.deepEqual(await saveRating({ ...base, tx: TX, score: 2, rater: b.address }), { ok: false, error: "already_rated" });
    assert.deepEqual(await saveRating({ ...base, tx: TX, score: 5, rater: a.address }), { ok: true });
    assert.deepEqual(await saveRating({ ...base, tx: ("0x" + "cd".repeat(32)) as Hex, score: 3, rater: b.address }), { ok: true });
    const s = await ratingSummary("warden");
    assert.equal(s.count, 2);
    assert.equal(s.average, 4);
    assert.equal(s.recent[0].score, 3);
    void erc20Abi;
  });
});
