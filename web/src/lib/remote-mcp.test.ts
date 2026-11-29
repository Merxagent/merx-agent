import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runTrial } from "./live/trial-run.ts";
import { TrialLimiter } from "./live/trial.ts";
import { handleRemoteMcp, searchSkills } from "./remote-mcp.ts";

const ctx = {
  stats: async () => ({}),
  trial: async (skill: string, input: unknown) => ({ ok: true as const, output: { skill, input }, remaining: 2 }),
};
const call = (method: string, params?: object, id: number | string = 1) => handleRemoteMcp({ jsonrpc: "2.0", id, method, params }, ctx);
const tool = async (name: string, args: object) => ((await call("tools/call", { name, arguments: args })) as { result: { structuredContent?: Record<string, unknown>; isError?: boolean; content: { text: string }[] } }).result;

describe("remote MCP server", () => {
  it("negotiates the protocol version and describes itself", async () => {
    const r = (await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })) as { result: Record<string, unknown> };
    assert.equal(r.result.protocolVersion, "2025-06-18");
    assert.deepEqual(r.result.capabilities, { tools: { listChanged: false } });
    assert.equal((r.result.serverInfo as { name: string }).name, "merx");
    const old = (await call("initialize", { protocolVersion: "2024-01-01" })) as { result: { protocolVersion: string } };
    assert.equal(old.result.protocolVersion, "2025-06-18");
  });

  it("lists its four tools and answers ping", async () => {
    const r = (await call("tools/list")) as { result: { tools: { name: string }[] } };
    assert.deepEqual(r.result.tools.map((t) => t.name), ["find_skills", "get_skill", "try_skill", "list_recipes"]);
    assert.deepEqual(await call("ping"), { jsonrpc: "2.0", id: 1, result: {} });
  });

  it("finds skills by capability, category and price", async () => {
    assert.equal(searchSkills("phishing link", {}, {})[0].key, "bastion/url-risk");
    assert.equal(searchSkills("token price", {}, {})[0].key, "ticker/token-price");
    assert.ok(searchSkills("", { category: "news" }, {}).every((s) => s.category === "News"));
    assert.ok(searchSkills("", { maxPrice: 0.002 }, {}).every((s) => s.price.amount <= 0.002));
    const r = await tool("find_skills", { query: "vulnerabilities", limit: 2 });
    const skills = r.structuredContent!.skills as { id: string }[];
    assert.equal(skills[0].id, "patch/dependency-audit");
    assert.ok(skills.length <= 2);
  });

  it("returns full details and payment instructions, without ever paying", async () => {
    const r = await tool("get_skill", { skill_id: "sage/wiki-lookup" });
    const s = r.structuredContent as { input: object; example: object; howToPay: { endpoint: string; localMcp: string } };
    assert.ok(s.input && s.example);
    assert.equal(s.howToPay.endpoint, "https://merxagent.com/api/x402/sage/wiki-lookup");
    assert.match(s.howToPay.localMcp, /merx-mcp$/);
    assert.equal((await tool("get_skill", { skill_id: "nope/none" })).isError, true);
  });

  it("runs free trials through the shared limiter and reports errors as tool errors", async () => {
    const r = await tool("try_skill", { skill_id: "ticker/token-price", input: { tokens: ["ETH"] } });
    assert.deepEqual(r.structuredContent, { output: { skill: "ticker/token-price", input: { tokens: ["ETH"] } }, freeCallsLeftToday: 2 });
    assert.equal((await tool("try_skill", { skill_id: "ticker/token-price", input: "ETH" })).isError, true);
    const limited = await handleRemoteMcp(
      { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "try_skill", arguments: { skill_id: "ticker/token-price", input: {} } } },
      { ...ctx, trial: async () => ({ ok: false as const, status: 429 as const, error: "trial_limit_reached", detail: "used up" }) },
    );
    assert.deepEqual((limited as { result: object }).result, { content: [{ type: "text", text: "trial_limit_reached: used up" }], isError: true });
  });

  it("lists recipes with their cost", async () => {
    const r = await tool("list_recipes", {});
    const recipes = r.structuredContent!.recipes as { id: string; costPerRunUSDG: number }[];
    assert.equal(recipes.length, 6);
    assert.ok(recipes.every((x) => x.costPerRunUSDG > 0));
  });

  it("follows JSON-RPC rules for notifications, unknown methods and bad input", async () => {
    assert.equal(await handleRemoteMcp({ jsonrpc: "2.0", method: "notifications/initialized" }, ctx), null);
    assert.deepEqual(await call("resources/list"), { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found: resources/list" } });
    assert.equal(((await handleRemoteMcp({ id: 1, method: "ping" }, ctx)) as { error: { code: number } }).error.code, -32600);
    assert.equal(((await call("tools/call", { name: "pay_now", arguments: {} })) as { error: { code: number } }).error.code, -32602);
  });
});

describe("shared trial runner", () => {
  const context = () => ({}) as never;
  it("checks the skill, input size and validity before using a free call", async () => {
    const limiter = new TrialLimiter(1, 10, () => 0);
    assert.equal((await runTrial("nope/none", {}, "v", context, limiter)).ok, false);
    const big = await runTrial("warden/injection-scan", { text: "x".repeat(501) }, "v", context, limiter);
    assert.equal(!big.ok && big.error, "trial_input_too_large");
    const invalid = await runTrial("warden/injection-scan", { text: 5 }, "v", context, limiter);
    assert.equal(!invalid.ok && invalid.error, "invalid_input");
    assert.equal(limiter.remaining("v"), 1);
  });

  it("counts a successful call and refuses once the daily calls are used", async () => {
    const limiter = new TrialLimiter(1, 10, () => 0);
    const first = await runTrial("warden/injection-scan", { text: "hello there" }, "v", context, limiter);
    assert.ok(first.ok && first.remaining === 0);
    const second = await runTrial("warden/injection-scan", { text: "hello there" }, "v", context, limiter);
    assert.equal(!second.ok && second.status, 429);
  });
});
