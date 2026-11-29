import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { listedSkills } from "./data.ts";
import { checkSkills, dailyShares, loadHealth, recordSample, uptimePercent } from "./health.ts";
import { resetMemoryStore } from "./store.ts";

const PAY_TO = "0x2fd96C03DFb3db7A2486276Dd4b19999487295a0";
const quote = (amount: string, payTo = PAY_TO) =>
  new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": encodeHeader({ accepts: [{ amount, payTo }] }) } });

describe("health checks", () => {
  it("marks a skill up only for a 402 quote at the catalog price to the right payee", async () => {
    const [a, b, c, d] = listedSkills;
    const fake = (async (url: string) => {
      if (url.endsWith(a.key)) return quote(String(Math.round(a.price.amount * 1e6)));
      if (url.endsWith(b.key)) return quote("999999");
      if (url.endsWith(c.key)) return quote(String(Math.round(c.price.amount * 1e6)), "0x0000000000000000000000000000000000000001");
      if (url.endsWith(d.key)) return new Response("{}", { status: 503 });
      throw new Error("unexpected");
    }) as unknown as typeof fetch;
    const r = await checkSkills("https://site.test", PAY_TO, fake);
    assert.deepEqual([r[a.key], r[b.key], r[c.key], r[d.key]], [true, false, false, false]);
    assert.equal((await checkSkills("https://site.test", null, fake))[a.key], false);
  });

  it("aggregates samples per day, skips samples that come too fast, and computes uptime", async () => {
    resetMemoryStore();
    const t0 = Date.parse("2026-10-10T10:00:00Z");
    assert.equal(await recordSample({ x: true, chain: true }, t0), true);
    assert.equal(await recordSample({ x: false, chain: true }, t0 + 60_000), false);
    assert.equal(await recordSample({ x: false, chain: true }, t0 + 10 * 60_000), true);
    assert.equal(await recordSample({ x: true, chain: true }, t0 + 86_400_000), true);
    const s = await loadHealth();
    assert.equal(s.since, "2026-10-10");
    assert.deepEqual(s.days["2026-10-10"].x, { up: 1, total: 2 });
    assert.equal(uptimePercent(s, "x"), 66.67);
    assert.equal(uptimePercent(s, "chain"), 100);
    assert.equal(uptimePercent(s, "missing"), null);
    const bars = dailyShares(s, "x", 3, t0 + 86_400_000);
    assert.deepEqual(bars.map((b) => b.share), [null, 0.5, 1]);
  });
});
