import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { isPrivateCall, markPrivateCall, markResponsePrivate, privateCallCount, privateContext, wantsPrivate } from "./buyer-privacy.ts";
import { LIVE_SKILLS, type LiveContext } from "./live/skills.ts";
import { readJson, resetMemoryStore } from "./store.ts";

const TX = `0x${"ab".repeat(32)}`;
const req = (value?: string) => new Request("https://merxagent.com/api/x402/warden/injection-scan", { method: "POST", headers: value === undefined ? {} : { "X-Merx-Private": value } });

describe("buyer private mode", () => {
  beforeEach(() => resetMemoryStore());

  it("switches on only for the exact value 1", () => {
    assert.equal(wantsPrivate(req("1")), true);
    assert.equal(wantsPrivate(req(" 1 ")), true);
    for (const v of [undefined, "0", "true", "yes", ""]) assert.equal(wantsPrivate(req(v)), false, String(v));
  });

  it("runs skills with no AI model and no Priors lookup", async () => {
    let priorsAsked = false;
    const ctx = { ai: { brain: {} as never, tier: "paid" }, credit: async () => ((priorsAsked = true), null) } as unknown as LiveContext;
    const p = privateContext(ctx);
    assert.equal(p.ai, null);
    assert.equal(p.private, true);
    assert.equal(await p.credit!("0x0000000000000000000000000000000000000001"), null);
    assert.equal(priorsAsked, false);
  });

  it("refuses up front the skills that only an AI model can answer", () => {
    assert.equal(LIVE_SKILLS["herald/x-pulse"].needsAi, true);
    assert.equal(LIVE_SKILLS["warden/injection-scan"].needsAi, undefined);
  });

  it("remembers a private call without its skill, buyer or amount, so /api/sales can refuse it", async () => {
    await markPrivateCall(TX);
    await markPrivateCall(TX);
    assert.equal(await isPrivateCall(TX), true);
    assert.equal(await isPrivateCall(TX.toUpperCase().replace("0X", "0x")), true);
    assert.equal(await isPrivateCall(`0x${"cd".repeat(32)}`), false);
    assert.equal(await privateCallCount(), 1, "the same payment is counted once");
    // The stored key is a hash, never the transaction.
    for (const prefix of ["00", "7f", "ff"]) assert.equal(JSON.stringify(await readJson(`private/buyer-calls/${prefix}.json`, {})).includes("ab".repeat(8)), false);
    const stored = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
    const docs = await Promise.all(stored.map((b) => readJson<{ keys?: string[] }>(`private/buyer-calls/${b}.json`, {})));
    const keys = docs.flatMap((d) => d.keys ?? []);
    assert.equal(keys.length, 1);
    assert.notEqual(keys[0], TX.slice(2));
  });

  it("labels the response and keeps it out of caches", async () => {
    const res = markResponsePrivate(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "cache-control": "public, max-age=60" } }));
    assert.equal(res.headers.get("x-merx-private"), "on");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), { ok: true });
  });
});
