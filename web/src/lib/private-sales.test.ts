import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { checkStealthAddress, parseStealthMetaAddress, spendingPublicKey, stealthMetaAddress, stealthPrivateKey } from "../../sdk/src/stealth.ts";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { MERX_SPLITTER } from "./contracts.ts";
import { checkQuote } from "./listings.ts";
import { announce, announcedBalances, isAnnounced, listAnnouncements, privateEndpointMeta, privateQuote, resetBalancesCache } from "./private-sales.ts";
import { resetMemoryStore } from "./store.ts";

process.env.MERX_STEALTH_SECRET = `0x${"7a".repeat(32)}`;
const keys = { spendingKey: `0x${"11".repeat(32)}`, viewingKey: `0x${"22".repeat(32)}` } as const;
const metaUri = stealthMetaAddress(keys);
const meta = parseStealthMetaAddress(metaUri)!;

describe("private sales", () => {
  beforeEach(() => resetMemoryStore());

  it("gives each quote its own address, and the paid retry the same one", () => {
    const a = privateQuote(meta);
    const b = privateQuote(meta);
    assert.notEqual(a.stealthAddress, b.stealthAddress);
    assert.deepEqual(privateQuote(meta, a.nonce), a);
    // A malformed nonce starts a new quote instead of failing.
    assert.match(privateQuote(meta, "nope").nonce, /^0x[0-9a-f]{32}$/);
  });

  it("pays an address only the seller can find and spend from", () => {
    const q = privateQuote(meta);
    assert.equal(checkStealthAddress(q, keys.viewingKey, spendingPublicKey(keys)), true);
    assert.equal(privateKeyToAccount(stealthPrivateKey(q, keys)).address, q.stealthAddress);
  });

  it("announces before settlement and fills in the transaction once settled", async () => {
    const q = privateQuote(meta);
    await announce(q);
    await announce(q);
    assert.equal(await isAnnounced(q.stealthAddress), true);
    assert.equal((await listAnnouncements()).length, 1);
    await announce(q, "0xabc");
    const [item] = await listAnnouncements();
    assert.equal(item.transaction, "0xabc");
    assert.equal(await isAnnounced(privateQuote(meta).stealthAddress), false);
  });

  it("answers balances for every announced address at once, so a request never names a seller's addresses", async () => {
    resetBalancesCache();
    const [a, b] = [privateQuote(meta), privateQuote(meta)];
    await announce(a, "0x1");
    await announce(b, "0x2");
    const reads: string[] = [];
    const read = async (address: string) => {
      reads.push(address);
      return address === a.stealthAddress ? BigInt(11_000) : null;
    };
    const balances = await announcedBalances(read, 1_000);
    assert.deepEqual(balances, { [a.stealthAddress]: "11000", [b.stealthAddress]: null });
    // Within the cache window the chain is not read again.
    await announcedBalances(read, 20_000);
    assert.equal(reads.length, 2);
    await announcedBalances(read, 40_000);
    assert.equal(reads.length, 4);
    resetBalancesCache();
  });

  it("recognises Merx private endpoints only on this site", () => {
    assert.ok(privateEndpointMeta(`https://merxagent.com/api/studio/x402/abcdefghij/${metaUri}`));
    assert.equal(privateEndpointMeta(`https://evil.example/api/studio/x402/abcdefghij/${metaUri}`), null);
    assert.equal(privateEndpointMeta("https://merxagent.com/api/studio/x402/abcdefghij/0x867f76205283c7445F77a0d6Ee24eDF0F323aF04"), null);
  });

  it("lists hosted agents only when they are paid through MerxSplitter, to the right seller", async () => {
    const quoteFor = (payTo: string) => async () => ({
      status: 402,
      paymentRequired: encodeHeader({
        x402Version: 2,
        accepts: [{ scheme: "exact", network: "eip155:4663", asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", amount: "20000", payTo, extra: { assetTransferMethod: "eip3009" } }],
      }),
    });
    const owner = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
    const other = "0x26f8a327646D9EA911aE967b658993A655c883cA";
    const privateEndpoint = `https://merxagent.com/api/studio/x402/abcdefghij/${metaUri}`;
    assert.equal((await checkQuote(privateEndpoint, {}, owner, quoteFor(MERX_SPLITTER))).ok, true);
    assert.equal((await checkQuote(privateEndpoint, {}, owner, quoteFor("0x000000000000000000000000000000000000dEaD"))).ok, false);
    const walletEndpoint = `https://merxagent.com/api/studio/x402/abcdefghij/${owner}`;
    assert.equal((await checkQuote(walletEndpoint, {}, owner, quoteFor(MERX_SPLITTER))).ok, true);
    // A hosted agent that pays someone else cannot be listed by this wallet.
    assert.equal((await checkQuote(`https://merxagent.com/api/studio/x402/abcdefghij/${other}`, {}, owner, quoteFor(MERX_SPLITTER))).ok, false);
  });
});
