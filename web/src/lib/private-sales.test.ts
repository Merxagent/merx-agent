import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { checkStealthAddress, parseStealthMetaAddress, spendingPublicKey, stealthMetaAddress, stealthPrivateKey } from "../../sdk/src/stealth.ts";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { checkQuote } from "./listings.ts";
import { announce, isAnnounced, listAnnouncements, privateEndpointMeta, privateQuote } from "./private-sales.ts";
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

  it("recognises Merx private endpoints only on this site", () => {
    assert.ok(privateEndpointMeta(`https://merxagent.com/api/studio/x402/abcdefghij/${metaUri}`));
    assert.equal(privateEndpointMeta(`https://evil.example/api/studio/x402/abcdefghij/${metaUri}`), null);
    assert.equal(privateEndpointMeta("https://merxagent.com/api/studio/x402/abcdefghij/0x867f76205283c7445F77a0d6Ee24eDF0F323aF04"), null);
  });

  it("lets a private endpoint be listed when its quote matches the meta-address", async () => {
    const endpoint = `https://merxagent.com/api/studio/x402/abcdefghij/${metaUri}`;
    const quoteFor = (payTo: string, nonce: string) => ({
      status: 402,
      paymentRequired: encodeHeader({
        x402Version: 2,
        accepts: [{ scheme: "exact", network: "eip155:4663", asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", amount: "20000", payTo, extra: { assetTransferMethod: "eip3009", stealth: { nonce } } }],
      }),
    });
    const owner = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
    const q = privateQuote(meta);
    assert.equal((await checkQuote(endpoint, {}, owner, async () => quoteFor(q.stealthAddress, q.nonce))).ok, true);
    const forged = await checkQuote(endpoint, {}, owner, async () => quoteFor("0x000000000000000000000000000000000000dEaD", q.nonce));
    assert.equal(forged.ok, false);
  });
});
