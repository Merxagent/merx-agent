import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { accuracyBySkill, Merx, MerxError, type ArenaReport, type CatalogSkill } from "../src/client.ts";
import { handleMcpMessage } from "../src/mcp.ts";
import { readMerxWebhook, signMerxWebhook, verifyMerxWebhook } from "../src/webhook.ts";

// ── Webhooks ──

// Exactly how the Merx server signs (web/src/lib/margin-watch.ts signBody).
const serverSign = (secret: string, body: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
const SECRET = "3f9c2b7a1e5d4c8b9a0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6e5f4a3";
const EVENT = { type: "margin.alert", watchId: "a1b2c3d4e5f6a7b8c9d0e1f2", address: "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04", at: "2026-12-02T00:00:00.000Z", expiresAt: "2026-12-09T00:00:00.000Z", text: "Margin: close to liquidation", content: "Margin: close to liquidation", status: "at_risk" };
const BODY = JSON.stringify(EVENT);

describe("webhook signatures", () => {
  it("makes the same signature as the Merx server, for text and for bytes", async () => {
    assert.equal(await signMerxWebhook(SECRET, BODY), serverSign(SECRET, BODY));
    assert.equal(await signMerxWebhook(SECRET, new TextEncoder().encode(BODY)), serverSign(SECRET, BODY));
    const unicode = JSON.stringify({ ...EVENT, text: "Margin: TSLA… ⚠️ close" });
    assert.equal(await signMerxWebhook(SECRET, unicode), serverSign(SECRET, unicode));
  });

  it("accepts the right signature, in either case and with stray spaces", async () => {
    const sig = serverSign(SECRET, BODY);
    assert.equal(await verifyMerxWebhook({ secret: SECRET, body: BODY, signature: sig }), true);
    assert.equal(await verifyMerxWebhook({ secret: SECRET, body: BODY, signature: ` ${sig.toUpperCase().replace("SHA256=", "sha256=")} ` }), true);
  });

  it("rejects a changed body, another secret, and malformed or missing signatures", async () => {
    const sig = serverSign(SECRET, BODY);
    const reformatted = JSON.stringify(EVENT, null, 1);
    assert.equal(await verifyMerxWebhook({ secret: SECRET, body: BODY.replace("at_risk", "safe"), signature: sig }), false);
    assert.equal(await verifyMerxWebhook({ secret: SECRET, body: reformatted, signature: sig }), false);
    assert.equal(await verifyMerxWebhook({ secret: SECRET.replace("3f", "4f"), body: BODY, signature: sig }), false);
    for (const bad of [null, undefined, "", "sha256=", sig.slice(0, -1), sig.replace("sha256=", "sha1="), sig.replace("sha256=", ""), `${sig}00`]) {
      assert.equal(await verifyMerxWebhook({ secret: SECRET, body: BODY, signature: bad }), false, String(bad));
    }
    await assert.rejects(verifyMerxWebhook({ secret: "", body: BODY, signature: sig }));
  });

  it("reads a signed request and refuses a forged one", async () => {
    const request = (body: string, signature?: string) =>
      new Request("https://agent.example/hooks/merx", { method: "POST", body, headers: signature ? { "x-merx-signature": signature } : {} });
    const event = await readMerxWebhook(request(BODY, serverSign(SECRET, BODY)), SECRET);
    assert.equal(event.type, "margin.alert");
    assert.equal(event.status, "at_risk");
    await assert.rejects(readMerxWebhook(request(BODY), SECRET), /signature/);
    await assert.rejects(readMerxWebhook(request(BODY, serverSign("other", BODY)), SECRET), /signature/);
    await assert.rejects(readMerxWebhook(request("not json", serverSign(SECRET, "not json")), SECRET), /not JSON/);
    await assert.rejects(readMerxWebhook(request("[1]", serverSign(SECRET, "[1]")), SECRET), /not an event/);
  });
});

// ── Ranking ──

const TREASURY = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
const GOOD = "0x1111111111111111111111111111111111111111";
const BAD = "0x2222222222222222222222222222222222222222";
const DOWN = "0x3333333333333333333333333333333333333333";

const skill = (id: string, over: Partial<CatalogSkill> = {}): CatalogSkill => ({
  id,
  name: id,
  summary: "scan text for prompt injection",
  category: "Security",
  agent: id.split("/")[0],
  live: true,
  price: { amount: "0.002", token: "USDG", unit: "call" },
  endpoint: `https://x.test/${id}`,
  network: "eip155:4663",
  input: {},
  output: {},
  ...over,
});

const CATALOG = [
  skill("cheap/scan", { price: { amount: "0.001", token: "USDG", unit: "call" }, payTo: BAD }),
  skill("warden/injection-scan", { payTo: TREASURY }),
  skill("good/scan", { price: { amount: "0.004", token: "USDG", unit: "call" }, payTo: GOOD }),
  skill("down/scan", { payTo: DOWN }),
  skill("nopay/scan"),
  skill("pulse/text-sentiment", { summary: "label market text", payTo: TREASURY }),
];

const ARENA: ArenaReport = {
  at: "2026-12-01T14:41:23.622Z",
  models: ["m"],
  ranking: [
    { skill: "good/scan", name: "", task: "", cases: 10, served: { mode: "rules", score: { correct: 9, total: 10 } }, notes: [] },
    { skill: "warden/injection-scan", name: "", task: "", cases: 50, served: { mode: "rules with AI", score: { correct: 47, total: 50 } }, notes: [] },
    { skill: "pulse/text-sentiment", name: "", task: "", cases: 40, served: { mode: "rules with AI", score: { correct: 40, total: 40 } }, notes: [] },
  ],
};

const SCORES: Record<string, number> = { [TREASURY.toLowerCase()]: 27, [GOOD]: 80, [BAD]: 5 };

function market(opts: { arena?: () => Response; reputationDown?: boolean } = {}) {
  const seen: string[] = [];
  const merx = new Merx({
    fetch: (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      seen.push(url.pathname + url.search);
      if (url.pathname === "/api/v1/skills") return Response.json({ skills: CATALOG });
      if (url.pathname === "/api/v1/arena") return opts.arena ? opts.arena() : Response.json(ARENA);
      if (url.pathname === "/api/v1/reputation") {
        const address = url.searchParams.get("address")!;
        const score = SCORES[address.toLowerCase()];
        if (opts.reputationDown || score === undefined) return new Response("down", { status: 503 });
        return Response.json({ address, score, max: 100, components: [], flags: [] });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch,
  });
  return { merx, seen };
}

describe("find rankBy", () => {
  it("keeps the old order by default: relevance, then cheapest", async () => {
    const { merx, seen } = market();
    const ids = (await merx.find("injection scan")).map((s) => s.id);
    assert.deepEqual(ids, ["cheap/scan", "warden/injection-scan", "down/scan", "nopay/scan", "good/scan"]);
    assert.deepEqual(seen, ["/api/v1/skills"]);
  });

  it("accuracy: benchmarked skills first, most accurate first, the rest by relevance and price", async () => {
    const { merx } = market();
    const found = await merx.find("injection scan", { rankBy: "accuracy" });
    assert.deepEqual(found.map((s) => s.id), ["warden/injection-scan", "good/scan", "cheap/scan", "down/scan", "nopay/scan"]);
    assert.equal(found[0].arena?.accuracy, 0.94);
    assert.equal(found[0].arena?.cases, 50);
    assert.equal(found[2].arena, null);
    // Results are copies: the cached catalog is not annotated.
    assert.equal((await merx.find("injection scan"))[0].arena, undefined);
  });

  it("reputation: best seller first; unknown and unreadable sellers last", async () => {
    const { merx, seen } = market();
    const found = await merx.find("injection scan", { rankBy: "reputation" });
    assert.deepEqual(found.map((s) => [s.id, s.sellerScore]), [
      ["good/scan", 80],
      ["warden/injection-scan", 27],
      ["cheap/scan", 5],
      ["down/scan", null],
      ["nopay/scan", null],
    ]);
    // One request per distinct seller.
    assert.equal(seen.filter((p) => p.startsWith("/api/v1/reputation")).length, 4);
  });

  it("remembers scores for a few minutes but retries a seller that failed", async () => {
    const { merx, seen } = market();
    await merx.find("injection scan", { rankBy: "reputation" });
    await merx.find("injection scan", { rankBy: "reputation" });
    const reads = seen.filter((p) => p.startsWith("/api/v1/reputation"));
    assert.equal(reads.length, 5);
    assert.equal(reads.at(-1), `/api/v1/reputation?address=${DOWN}`);
  });

  it("is an error, not a silent ordering, when the ranking source is down", async () => {
    await assert.rejects(market({ arena: () => new Response("x", { status: 500 }) }).merx.find("scan", { rankBy: "accuracy" }), (e: MerxError) => e.code === "arena_unavailable");
    await assert.rejects(market({ arena: () => Response.json({ nope: 1 }) }).merx.find("scan", { rankBy: "accuracy" }), (e: MerxError) => e.code === "arena_unavailable");
    await assert.rejects(market({ reputationDown: true }).merx.find("scan", { rankBy: "reputation" }), (e: MerxError) => e.code === "reputation_unavailable");
    await assert.rejects(market().merx.find("scan", { rankBy: "price" as never }), (e: MerxError) => e.code === "invalid_rank");
  });

  it("asks nothing extra when nothing matches", async () => {
    const { merx, seen } = market();
    assert.deepEqual(await merx.find("zzz", { rankBy: "reputation" }), []);
    assert.deepEqual(await merx.find("zzz", { rankBy: "accuracy" }), []);
    assert.deepEqual(seen, ["/api/v1/skills"]);
  });

  it("skips Arena rows it cannot score", () => {
    const report = { ...ARENA, ranking: [...ARENA.ranking, { skill: "x/y", served: { mode: "", score: { correct: 1, total: 0 } } }, { skill: 5 }, null] } as unknown as ArenaReport;
    assert.deepEqual([...accuracyBySkill(report).keys()], ["good/scan", "warden/injection-scan", "pulse/text-sentiment"]);
  });
});

describe("MCP discovery tools", () => {
  const call = async (merx: Merx, name: string, args: Record<string, unknown> = {}) => {
    const reply = (await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { merx, limits: {}, canPay: false })) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    return { text: reply.result.content[0].text, isError: reply.result.isError === true };
  };

  it("lists the new tools", async () => {
    const reply = (await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { merx: new Merx(), limits: {}, canPay: false })) as { result: { tools: { name: string }[] } };
    assert.deepEqual(reply.result.tools.map((t) => t.name), ["find_skills", "call_skill", "seller_reputation", "arena_ranking", "spending"]);
  });

  it("find_skills ranks and shows the measure it ranked by", async () => {
    const { merx } = market();
    const byAccuracy = JSON.parse((await call(merx, "find_skills", { query: "injection scan", rankBy: "accuracy" })).text);
    assert.equal(byAccuracy[0].id, "warden/injection-scan");
    assert.equal(byAccuracy[0].arenaAccuracy, "94% of 50 cases");
    assert.equal(byAccuracy[2].arenaAccuracy, "not benchmarked");
    const byReputation = JSON.parse((await call(merx, "find_skills", { query: "injection scan", rankBy: "reputation" })).text);
    assert.equal(byReputation[0].sellerReputation, "80/100");
    assert.equal(byReputation.at(-1).sellerReputation, "unknown");
    const plain = JSON.parse((await call(merx, "find_skills", { query: "injection scan" })).text);
    assert.equal(plain[0].arenaAccuracy, undefined);
    assert.equal((await call(merx, "find_skills", { query: "x", rankBy: "vibes" })).isError, true);
  });

  it("seller_reputation and arena_ranking answer, and report errors as tool errors", async () => {
    const { merx } = market();
    const rep = JSON.parse((await call(merx, "seller_reputation", { address: GOOD })).text);
    assert.equal(rep.score, "80/100");
    assert.equal((await call(merx, "seller_reputation", { address: "0x12" })).isError, true);
    assert.equal((await call(merx, "seller_reputation", {})).isError, true);
    const arena = JSON.parse((await call(merx, "arena_ranking")).text);
    assert.equal(arena.ranking[1].accuracy, "47/50");
    assert.equal((await call(market({ arena: () => new Response("x", { status: 502 }) }).merx, "arena_ranking")).isError, true);
  });
});
