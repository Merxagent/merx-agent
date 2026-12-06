// Listings, ratings and holder passes signed by a contract wallet: here an ERC-6551 token-bound account whose
// isValidSignature accepts its NFT owner's signature, as the reference account does.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { encodeAbiParameters, getAddress, pad, recoverMessageAddress, toEventSelector, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { verifyHolderPass } from "./holders.ts";
import { activeListings, listingMessage, removalMessage, removeListing, submitListing } from "./listings.ts";
import { holderPassMessage, utcDay } from "./merx-terms.ts";
import { ratingMessage, verifyRating } from "./ratings.ts";
import { resetMemoryStore } from "./store.ts";
import { signedBy, type MessageVerifier } from "./wallet-signature.ts";

const TBA = getAddress("0x6551655165516551655165516551655165516551");
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const PAY_TO = "0x2fd96C03DFb3db7A2486276Dd4b19999487295a0" as const;
const NOW = Date.parse("2026-12-06T12:00:00Z");
const owner = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());

/** The chain's answer for TBA: valid when its owner signed. Any other address has no code. */
const chain: MessageVerifier = {
  verifyMessage: (async ({ address, message, signature }: { address: Address; message: string; signature: Hex }) =>
    getAddress(address) === TBA && (await recoverMessageAddress({ message, signature })) === owner.address) as never,
};

describe("contract wallet signatures", () => {
  beforeEach(() => resetMemoryStore());

  it("accepts the wallet's own signature and refuses a stranger's", async () => {
    assert.equal(await signedBy(TBA, "hello", await owner.signMessage({ message: "hello" }), chain), true);
    assert.equal(await signedBy(TBA, "hello", await stranger.signMessage({ message: "hello" }), chain), false);
    // Without a way to ask the chain, only key signatures count.
    assert.equal(await signedBy(TBA, "hello", await owner.signMessage({ message: "hello" }), null), false);
  });

  it("lists and removes a skill paid to a token-bound account", async () => {
    const base = {
      agentName: "JazzCat",
      name: "Tune",
      summary: "Names the tune from a short description.",
      category: "Research",
      endpoint: "https://jazzcat.example/v1/tune",
      payTo: TBA,
      input: { text: "string" },
      output: { tune: "string" },
      sampleInput: { text: "hello" },
      issued: new Date(NOW).toISOString(),
    };
    const probe = async () => ({
      status: 402,
      paymentRequired: encodeHeader({ x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:4663", asset: USDG, amount: "10000", payTo: TBA }] }),
    });
    const deps = { resolve: async () => ["93.184.216.34"], probe, now: () => NOW, verifier: chain };
    const forged = { ...base, signature: await stranger.signMessage({ message: listingMessage(base) }) };
    assert.deepEqual(await submitListing(forged, deps), { ok: false, error: "The listing must be signed by the pay-to wallet" });
    const signed = { ...base, signature: await owner.signMessage({ message: listingMessage(base) }) };
    const r = await submitListing(signed, deps);
    assert.equal(r.ok, true);
    assert.equal(r.ok && r.listing.payTo, TBA);

    const id = (await activeListings())[0].id;
    const issued = new Date(NOW).toISOString();
    assert.equal((await removeListing(id, issued, await stranger.signMessage({ message: removalMessage(id, issued) }), NOW, chain)).ok, false);
    assert.deepEqual(await removeListing(id, issued, await owner.signMessage({ message: removalMessage(id, issued) }), NOW, chain), { ok: true });
    assert.equal((await activeListings()).length, 0);
  });

  it("takes a rating from a token-bound account that paid", async () => {
    const tx = `0x${"cd".repeat(32)}` as Hex;
    const input = { skill: "warden/injection-scan", tx, score: 5, comment: "spot on" };
    const signature = await owner.signMessage({ message: ratingMessage(input) });
    const client = {
      getTransactionReceipt: async () => ({
        status: "success",
        logs: [{ address: USDG, topics: [toEventSelector("Transfer(address,address,uint256)"), pad(TBA), pad(PAY_TO)], data: encodeAbiParameters([{ type: "uint256" }], [2000n]) }],
      }),
      ...chain,
    } as never;
    const r = await verifyRating({ ...input, signature }, PAY_TO, client);
    assert.equal(r.ok && r.rating.rater, TBA);
    const forged = await stranger.signMessage({ message: ratingMessage(input) });
    assert.deepEqual(await verifyRating({ ...input, signature: forged }, PAY_TO, client), { ok: false, error: "no_matching_payment" });
  });

  it("accepts a holder pass from a token-bound account", async () => {
    const day = utcDay(NOW);
    const pass = async (signer: typeof owner) =>
      Buffer.from(JSON.stringify({ address: TBA, day, signature: await signer.signMessage({ message: holderPassMessage(TBA, day) }) })).toString("base64");
    assert.equal(await verifyHolderPass(await pass(owner), NOW, chain), TBA);
    assert.equal(await verifyHolderPass(await pass(stranger), NOW, chain), null);
  });
});
