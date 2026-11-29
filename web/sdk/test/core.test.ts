import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashDomain } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPaymentPayload, eip712Domain, isWellFormedPayload, randomNonce, recoverPayer } from "../src/eip3009.ts";
import { decodeHeader, encodeHeader, tryDecodeHeader } from "../src/encoding.ts";
import { ROBINHOOD, chainIdFromCaip2, networkByCaip2 } from "../src/networks.ts";
import { PolicyGuard } from "../src/policy.ts";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "../src/types.ts";
import { SPEC_PAYMENT_REQUIRED, SPEC_PAYMENT_RESPONSE, SPEC_PAYMENT_SIGNATURE } from "./spec-fixtures.ts";

const req = (over: Partial<PaymentRequirements> = {}): PaymentRequirements => ({
  scheme: "exact",
  network: ROBINHOOD.caip2,
  amount: "2000",
  asset: ROBINHOOD.usdg.address,
  payTo: "0x1111111111111111111111111111111111111111",
  maxTimeoutSeconds: 120,
  extra: { assetTransferMethod: "eip3009", name: "Global Dollar", version: "1" },
  ...over,
});

describe("encoding", () => {
  it("decodes the spec's PAYMENT-REQUIRED example", () => {
    const pr = decodeHeader<PaymentRequired>(SPEC_PAYMENT_REQUIRED);
    assert.equal(pr.x402Version, 2);
    assert.equal(pr.accepts[0].scheme, "exact");
    assert.equal(pr.accepts[0].amount, "10000");
    assert.equal(pr.accepts[0].extra?.name, "USDC");
  });

  it("decodes the spec's PAYMENT-RESPONSE example", () => {
    const r = decodeHeader<SettleResponse>(SPEC_PAYMENT_RESPONSE);
    assert.equal(r.success, true);
    assert.match(r.transaction, /^0x[0-9a-f]{64}$/);
  });

  it("round-trips unicode without corruption", () => {
    const value = { note: "Laba naik 12% — ✓ 日本", n: 1 };
    assert.deepEqual(decodeHeader(encodeHeader(value)), value);
  });

  it("returns null for garbage instead of throwing", () => {
    assert.equal(tryDecodeHeader("%%%not-base64"), null);
    assert.equal(tryDecodeHeader(null), null);
    assert.equal(tryDecodeHeader(btoa("not json")), null);
  });
});

describe("networks", () => {
  it("parses CAIP-2 identifiers", () => {
    assert.equal(chainIdFromCaip2("eip155:4663"), 4663);
    assert.equal(chainIdFromCaip2("solana:abc"), null);
    assert.equal(networkByCaip2("eip155:4663")?.key, "robinhood");
  });

  it("uses the USDG EIP-712 domain whose separator matches the on-chain value", () => {
    const separator = hashDomain({
      domain: { name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version, chainId: BigInt(ROBINHOOD.chainId), verifyingContract: ROBINHOOD.usdg.address },
      types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }] },
    });
    assert.equal(separator, "0x7a3d7400b27830f4f91c2c16a082486d67c1befecaec2f53b33f1f35d5b62036");
  });
});

describe("eip3009", () => {
  it("recovers the payer of the spec's real PAYMENT-SIGNATURE example", async () => {
    const payload = decodeHeader<PaymentPayload>(SPEC_PAYMENT_SIGNATURE);
    assert.ok(isWellFormedPayload(payload));
    assert.equal((await recoverPayer(payload)).toLowerCase(), payload.payload.authorization.from.toLowerCase());
  });

  it("signs an authorization that recovers to the signer", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(account, req(), { now: 1_800_000_000 });
    assert.equal(payload.x402Version, 2);
    assert.equal(payload.payload.authorization.from, account.address);
    assert.equal(payload.payload.authorization.value, "2000");
    assert.equal(payload.payload.authorization.validAfter, String(1_800_000_000 - 600));
    assert.equal(payload.payload.authorization.validBefore, String(1_800_000_000 + 120));
    assert.equal(await recoverPayer(payload), account.address);
  });

  it("detects tampering with any signed field", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(account, req());
    const tampered = structuredClone(payload);
    tampered.payload.authorization.value = "1";
    assert.notEqual(await recoverPayer(tampered), account.address);
    const redirected = structuredClone(payload);
    redirected.payload.authorization.to = "0x2222222222222222222222222222222222222222";
    assert.notEqual(await recoverPayer(redirected), account.address);
  });

  it("refuses requirements without an EIP-712 domain or with bad values", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    assert.throws(() => eip712Domain(req({ extra: {} })));
    assert.throws(() => eip712Domain(req({ network: "solana:x" })));
    await assert.rejects(createPaymentPayload(account, req({ amount: "1.5" })));
    await assert.rejects(createPaymentPayload(account, req({ payTo: "nope" })));
  });

  it("produces unique 32-byte nonces", () => {
    const a = randomNonce();
    const b = randomNonce();
    assert.match(a, /^0x[0-9a-f]{64}$/);
    assert.notEqual(a, b);
  });

  it("rejects malformed payloads structurally", () => {
    assert.equal(isWellFormedPayload(null), false);
    assert.equal(isWellFormedPayload({ x402Version: 2 }), false);
    const good = decodeHeader<PaymentPayload>(SPEC_PAYMENT_SIGNATURE);
    const bad = structuredClone(good);
    bad.payload.authorization.nonce = "0x1234" as `0x${string}`;
    assert.equal(isWellFormedPayload(bad), false);
  });
});

describe("policy", () => {
  const u = (n: number) => BigInt(Math.round(n * 1e6));

  it("enforces per-call and daily caps with reservations", () => {
    const p = new PolicyGuard({ maxPerCall: "0.50", maxPerDay: "1" });
    assert.equal(p.check({ amount: u(0.6) }).ok, false);
    const a = p.reserve({ amount: u(0.5) });
    const b = p.reserve({ amount: u(0.5) });
    assert.ok(a.ok && b.ok);
    // Both in flight: a third must be refused even though nothing has settled yet.
    assert.equal(p.reserve({ amount: u(0.01) }).ok, false);
    if (a.ok) a.reservation.release();
    assert.equal(p.reserve({ amount: u(0.01) }).ok, true);
  });

  it("commits only once and ignores release after commit", () => {
    const p = new PolicyGuard({ maxPerDay: "1" });
    const r = p.reserve({ amount: u(0.4) });
    assert.ok(r.ok);
    if (!r.ok) return;
    r.reservation.commit();
    r.reservation.commit();
    r.reservation.release();
    assert.equal(p.spentToday(), u(0.4));
  });

  it("resets spending at the UTC day boundary", () => {
    let now = Date.parse("2026-10-02T23:59:00Z");
    const p = new PolicyGuard({ maxPerDay: "1" }, 6, () => now);
    const r = p.reserve({ amount: u(1) });
    assert.ok(r.ok);
    if (r.ok) r.reservation.commit();
    assert.equal(p.check({ amount: u(0.01) }).ok, false);
    now = Date.parse("2026-10-03T00:00:01Z");
    assert.equal(p.check({ amount: u(0.01) }).ok, true);
  });

  it("applies allowlist and expiry", () => {
    let now = Date.parse("2026-10-02T00:00:00Z");
    const p = new PolicyGuard({ allowAgents: ["warden"], expiresAt: "2026-10-03T00:00:00Z" }, 6, () => now);
    assert.equal(p.check({ amount: u(0.01), agentId: "other" }).ok, false);
    assert.equal(p.check({ amount: u(0.01) }).ok, false);
    assert.equal(p.check({ amount: u(0.01), agentId: "warden" }).ok, true);
    now = Date.parse("2026-10-03T00:00:00Z");
    assert.equal(p.check({ amount: u(0.01), agentId: "warden" }).ok, false);
  });

  it("rejects zero amounts and invalid expiry", () => {
    assert.equal(new PolicyGuard().check({ amount: BigInt(0) }).ok, false);
    assert.throws(() => new PolicyGuard({ expiresAt: "not a date" }));
  });
});
