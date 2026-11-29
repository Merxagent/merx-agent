import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashDomain, recoverTypedDataAddress, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodeHeader, encodeHeader } from "../src/encoding.ts";
import type { Facilitator } from "../src/facilitator.ts";
import { ROBINHOOD } from "../src/networks.ts";
import { ERC6538_REGISTRY, lookupMetaAddress, metaAddressBytes, privatePayee, privateQuote, registryEntryTypedData } from "../src/private.ts";
import { handlePaidRequest, type PaidSkill } from "../src/server.ts";
import { checkStealthAddress, parseStealthMetaAddress, spendingPublicKey, stealthKeysFromSignature, stealthMetaAddress, STEALTH_KEY_MESSAGE } from "../src/stealth.ts";
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from "../src/types.ts";

const SECRET = `0x${"ab".repeat(32)}` as Hex;
const keys = stealthKeysFromSignature(await privateKeyToAccount(generatePrivateKey()).signMessage({ message: STEALTH_KEY_MESSAGE }));
const META = stealthMetaAddress(keys);
const meta = parseStealthMetaAddress(META)!;

describe("private payee", () => {
  it("gives each quote its own address, the paid retry the same one, and only the seller can find it", () => {
    const a = privateQuote(meta, SECRET);
    const b = privateQuote(meta, SECRET);
    assert.notEqual(a.stealthAddress, b.stealthAddress);
    assert.deepEqual(privateQuote(meta, SECRET, a.nonce), a);
    assert.equal(checkStealthAddress(a, keys.viewingKey, spendingPublicKey(keys)), true);
    assert.match(privateQuote(meta, SECRET, "nope").nonce, /^0x[0-9a-f]{32}$/);
    // A different secret gives a different address for the same nonce.
    assert.notEqual(privateQuote(meta, `0x${"cd".repeat(32)}`, a.nonce).stealthAddress, a.stealthAddress);
  });

  it("refuses a malformed meta-address or secret", () => {
    assert.throws(() => privatePayee({ metaAddress: "st:eth:0x1234", secret: SECRET }));
    assert.throws(() => privatePayee({ metaAddress: META, secret: "0x1234" }));
    assert.equal(privatePayee({ metaAddress: META, secret: SECRET.slice(2) }).secret, SECRET);
  });

  it("quotes a one-time address and settles the paid retry to that same address", async () => {
    const seen: PaymentRequirements[] = [];
    const facilitator: Facilitator = {
      async verify(_p, r) {
        seen.push(r);
        return { isValid: true, payer: "0x0000000000000000000000000000000000000001" };
      },
      async settle(_p, r) {
        seen.push(r);
        return { success: true, transaction: "0xabc", network: r.network };
      },
    };
    const skill: PaidSkill<{ text: string }, { ok: true }> = {
      price: "0.002",
      payTo: privatePayee({ metaAddress: META, secret: SECRET }),
      network: ROBINHOOD,
      resource: { url: "https://seller.test/skill" },
      facilitator,
      validate: (input) => (typeof (input as { text?: unknown })?.text === "string" ? { ok: true, value: input as { text: string } } : { ok: false, error: "text" }),
      handler: async () => ({ ok: true }),
    };
    const post = (headers: Record<string, string> = {}) =>
      new Request("https://seller.test/skill", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hi" }) });

    const quote = decodeHeader<PaymentRequired>((await handlePaidRequest(post(), skill)).headers.get("PAYMENT-REQUIRED")!).accepts[0];
    const stealth = quote.extra?.stealth as { nonce: Hex; ephemeralPublicKey: Hex; viewTag: number; scheme: number };
    assert.equal(stealth.scheme, 1);
    assert.equal(checkStealthAddress({ stealthAddress: quote.payTo as Hex, ...stealth }, keys.viewingKey, spendingPublicKey(keys)), true);

    const payload = { x402Version: 2, accepted: quote, payload: { signature: "0x", authorization: { from: "0x0000000000000000000000000000000000000001", nonce: `0x${"01".repeat(32)}` } } } as unknown as PaymentPayload;
    const paid = await handlePaidRequest(post({ "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(paid.status, 200);
    assert.deepEqual(seen.map((r) => r.payTo), [quote.payTo, quote.payTo]);
    assert.deepEqual(seen[1].extra?.stealth, stealth);
  });
});

describe("ERC-6538 registry", () => {
  it("signs entries in the domain the deployed registry checks", async () => {
    const typed = registryEntryTypedData(meta, BigInt(0), ROBINHOOD.chain.id);
    // DOMAIN_SEPARATOR() of the registry on Robinhood Chain, read on 2026-11-30.
    assert.equal(hashDomain({ domain: { ...typed.domain, chainId: BigInt(typed.domain.chainId) }, types: { EIP712Domain: [
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
      { name: "verifyingContract", type: "address" },
    ] } }), "0xb4b198312994e495647cd27bed0033671c4d015953b9c93de02425b3ab9f4cc7");
    const wallet = privateKeyToAccount(generatePrivateKey());
    const signature = await wallet.signTypedData(typed);
    assert.equal(await recoverTypedDataAddress({ ...typed, signature }), wallet.address);
    assert.equal(typed.message.stealthMetaAddress, metaAddressBytes(meta));
    assert.equal(metaAddressBytes(meta).length, 2 + 132);
  });

  it("looks up a published meta-address, and null for a wallet without one", async () => {
    const reader = (value: Hex) => ({
      async readContract(args: { address: string; args: readonly unknown[] }) {
        assert.equal(args.address, ERC6538_REGISTRY);
        return value;
      },
    });
    assert.equal(await lookupMetaAddress(reader(metaAddressBytes(meta)), "0x0000000000000000000000000000000000000002"), META.toLowerCase());
    assert.equal(await lookupMetaAddress(reader("0x"), "0x0000000000000000000000000000000000000002"), null);
  });
});
