import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { activeListings, listingMessage, publicHttpsUrl, recheckListings, removalMessage, removeListing, submitListing, type Probe, type Submission } from "./listings.ts";
import { resetMemoryStore } from "./store.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const NOW = Date.parse("2026-10-10T12:00:00Z");
const publicDns = async () => ["93.184.216.34"];
const quoteProbe = (payTo: string, amount = "10000"): Probe => async () => ({
  status: 402,
  paymentRequired: encodeHeader({ x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:4663", asset: USDG, amount, payTo }] }),
});

async function submission(account = privateKeyToAccount(generatePrivateKey()), over: Partial<Submission> = {}) {
  const base = {
    agentName: "Acme Research",
    name: "Summarize",
    summary: "Summarizes a document in three sentences.",
    category: "Research",
    endpoint: "https://acme.example/v1/summarize",
    payTo: account.address,
    input: { text: "string" },
    output: { summary: "string" },
    sampleInput: { text: "hello" },
    issued: new Date(NOW).toISOString(),
    ...over,
  };
  const signature = await account.signMessage({ message: listingMessage(base) });
  return { account, sub: { ...base, signature } as Submission };
}

describe("independent listings", () => {
  beforeEach(() => resetMemoryStore());

  it("lists a skill whose endpoint quotes a valid payment to the signer", async () => {
    const { account, sub } = await submission();
    const r = await submitListing(sub, { resolve: publicDns, probe: quoteProbe(account.address), now: () => NOW });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.listing.price, "0.01");
    assert.equal((await activeListings()).length, 1);
  });

  it("blocks private, local and non-https endpoints", async () => {
    assert.equal(typeof (await publicHttpsUrl("http://acme.example/x", publicDns)), "string");
    assert.equal(typeof (await publicHttpsUrl("https://127.0.0.1/x", publicDns)), "string");
    assert.equal(typeof (await publicHttpsUrl("https://localhost/x", publicDns)), "string");
    assert.equal(typeof (await publicHttpsUrl("https://acme.example:8443/x", publicDns)), "string");
    assert.equal(typeof (await publicHttpsUrl("https://internal.example/x", async () => ["10.0.0.5"])), "string");
    assert.equal(typeof (await publicHttpsUrl("https://meta.example/x", async () => ["169.254.169.254"])), "string");
    assert.equal(typeof (await publicHttpsUrl("https://v6.example/x", async () => ["::1"])), "string");
    assert.equal(typeof (await publicHttpsUrl("https://mapped.example/x", async () => ["::ffff:192.168.1.1"])), "string");
    assert.ok((await publicHttpsUrl("https://acme.example/x", publicDns)) instanceof URL);
  });

  it("rejects listings signed by another wallet, stale signatures and bad quotes", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const intruder = privateKeyToAccount(generatePrivateKey());
    const forged = await submission(intruder, { payTo: owner.address });
    assert.deepEqual(await submitListing(forged.sub, { resolve: publicDns, probe: quoteProbe(owner.address), now: () => NOW }), { ok: false, error: "The listing must be signed by the pay-to wallet" });
    const stale = await submission(owner, { issued: new Date(NOW - 3_600_000).toISOString() });
    assert.equal((await submitListing(stale.sub, { resolve: publicDns, probe: quoteProbe(owner.address), now: () => NOW })).ok, false);
    const { sub } = await submission(owner);
    const deps = (probe: Probe) => ({ resolve: publicDns, probe, now: () => NOW });
    assert.equal((await submitListing(sub, deps(async () => ({ status: 200, paymentRequired: null })))).ok, false);
    assert.equal((await submitListing(sub, deps(quoteProbe(intruder.address)))).ok, false);
    assert.equal((await submitListing(sub, deps(quoteProbe(owner.address, "20000000")))).ok, false);
    assert.equal((await submitListing(sub, deps(async () => { throw new Error("timeout"); }))).ok, false);
  });

  it("keeps endpoints unique per owner, and only the owner can remove", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const a = await submission(owner);
    const deps = { resolve: publicDns, probe: quoteProbe(owner.address), now: () => NOW };
    assert.equal((await submitListing(a.sub, deps)).ok, true);
    const takeover = await submission(other, { agentName: "Other", name: "Thing" });
    assert.equal((await submitListing(takeover.sub, { ...deps, probe: quoteProbe(other.address) })).ok, false);
    const issued = new Date(NOW).toISOString();
    const id = (await activeListings())[0].id;
    const bad = await other.signMessage({ message: removalMessage(id, issued) });
    assert.deepEqual(await removeListing(id, issued, bad, NOW), { ok: false, error: "Only the pay-to wallet can remove this listing" });
    const good = await owner.signMessage({ message: removalMessage(id, issued) });
    assert.deepEqual(await removeListing(id, issued, good, NOW), { ok: true });
    assert.equal((await activeListings()).length, 0);
  });

  it("hides listings after repeated failed re-checks and restores them when they recover", async () => {
    const { account, sub } = await submission();
    await submitListing(sub, { resolve: publicDns, probe: quoteProbe(account.address), now: () => NOW });
    const down: Probe = async () => ({ status: 500, paymentRequired: null });
    for (let i = 0; i < 3; i++) await recheckListings({ resolve: publicDns, probe: down });
    assert.equal((await activeListings()).length, 0);
    await recheckListings({ resolve: publicDns, probe: quoteProbe(account.address) });
    assert.equal((await activeListings()).length, 1);
    await recheckListings({ resolve: publicDns, probe: quoteProbe(account.address, "50000") });
    const [l] = await activeListings();
    assert.equal(l.failures, 1, "a changed price counts as a failed check");
  });
});
