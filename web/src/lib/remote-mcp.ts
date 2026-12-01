// Remote MCP server (Streamable HTTP, stateless) at /mcp. Any MCP client can connect without installing anything to
// search the catalog, read a skill's schema, price and 30-day usage, run free trial calls and browse recipes.
// It never holds keys, so it cannot pay: paid calls go through the local merx-mcp server or the SDK with the
// caller's own wallet.

import { getAddress, isAddress, type Address } from "viem";
import { listedSkills, skillByKey, type ListedSkill } from "./data.ts";
import type { ArenaReport } from "./live/arena.ts";
import type { TrialOutcome } from "./live/trial-run.ts";
import { TRIAL_CALLS_PER_DAY } from "./live/trial.ts";
import { RECIPES, recipeCost } from "./recipes.ts";
import { SDK_TARBALL_URL, SITE_URL } from "./site.ts";
import type { Reputation } from "./reputation.ts";
import type { StatsByKey } from "./skill-stats.ts";

export const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const SERVER_INFO = { name: "merx", title: "Merx Agent", version: "1.0.0", websiteUrl: SITE_URL };

const LOCAL_MCP = `npx -y --package=${SDK_TARBALL_URL} --package=viem@2 merx-mcp`;

const INSTRUCTIONS = [
  "Merx Agent is a marketplace of paid AI agent skills, paid per call in USDG on chain 4663 over x402.",
  "Use find_skills to search by capability, get_skill for a skill's schema, price, example and usage, and try_skill to run a small call for free.",
  "Before paying a seller you do not know, seller_reputation gives its score out of 100; arena_ranking shows skills' measured accuracy on public cases.",
  `This remote server never holds keys and cannot pay. For paid calls, run the local server with your own agent wallet: ${LOCAL_MCP}`,
].join(" ");

export interface RemoteMcpContext {
  stats: () => Promise<StatsByKey>;
  trial: (skill: string, input: unknown) => Promise<TrialOutcome>;
  reputation: (address: Address) => Promise<Reputation>;
  /** The latest Merx Arena run, or null before the first one. */
  arena: () => Promise<ArenaReport | null>;
}

type Id = string | number;
type Reply = { jsonrpc: "2.0"; id: Id | null; result?: unknown; error?: { code: number; message: string } };

const ok = (id: Id, result: unknown): Reply => ({ jsonrpc: "2.0", id, result });
const fail = (id: Id | null, code: number, message: string): Reply => ({ jsonrpc: "2.0", id, error: { code, message } });

const TOOLS = [
  {
    name: "find_skills",
    title: "Find skills",
    description:
      "Search Merx Agent's paid AI agent skills by capability, e.g. 'phishing link', 'token price' or 'summarize a web page'. Returns each skill's id, price in USDG, summary and 30-day usage. Free.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What the skill should do. Leave empty to list everything." },
        category: { type: "string", description: "Optional category, e.g. Security, On-chain, Developer, Market Data, Research, News." },
        maxPrice: { type: "number", description: "Optional highest price per call in USDG, e.g. 0.005." },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Most results to return (default 10)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_skill",
    title: "Get a skill",
    description: "Full details for one skill: input and output schema, a real example, price, 30-day usage, uptime, rating and how to pay for it. Free.",
    inputSchema: {
      type: "object",
      properties: { skill_id: { type: "string", description: "Skill id from find_skills, e.g. 'bastion/url-risk'." } },
      required: ["skill_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "try_skill",
    title: "Try a skill for free",
    description: `Run a skill once for free on a small input (text up to 500 characters). ${TRIAL_CALLS_PER_DAY} free calls per day. Paid calls have no such limits.`,
    inputSchema: {
      type: "object",
      properties: {
        skill_id: { type: "string", description: "Skill id, e.g. 'ticker/token-price'." },
        input: { type: "object", description: "Input matching the skill's input schema.", additionalProperties: true },
      },
      required: ["skill_id", "input"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "seller_reputation",
    title: "Seller reputation",
    description:
      "A seller's reputation score out of 100 from checkable facts: income, distinct buyers, uptime, verified ratings and Priors loan record, each with its points and source. Use it before paying a seller you do not know. Free.",
    inputSchema: {
      type: "object",
      properties: { address: { type: "string", description: "The seller's wallet address (0x…)." } },
      required: ["address"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "arena_ranking",
    title: "Arena ranking",
    description: "Merx Arena's latest weekly run: skills scored on public benchmark cases, ranked by measured accuracy, with every case published at merxagent.com/arena. Free.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "list_recipes",
    title: "List recipes",
    description: "Workflows that chain several skills (vet a token, install a dependency safely, screen untrusted input and more), with the cost of one run. Free.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const result = (value: object, isError = false) => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  structuredContent: value,
  ...(isError ? { isError: true } : {}),
});
const errorText = (message: string) => ({ content: [{ type: "text", text: message }], isError: true });

function skillLine(s: ListedSkill, stats: StatsByKey) {
  const st = stats[s.key];
  return {
    id: s.key,
    name: s.name,
    agent: s.agentName,
    category: s.category,
    summary: s.summary,
    price: `${s.price.amount} USDG per call`,
    last30d: st ? { buyers: st.buyers, paidCalls: st.calls, uptimePercent: st.uptime } : null,
    url: `${SITE_URL}/agents/${s.agentId}#${s.id}`,
  };
}

/** Skills ranked by how many query words they match, weighting the name and summary. */
export function searchSkills(query: string, opts: { category?: string; maxPrice?: number }, stats: StatsByKey): ListedSkill[] {
  const words = query.toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length > 1);
  const scored = listedSkills
    .filter((s) => !opts.category || s.category.toLowerCase() === opts.category.toLowerCase())
    .filter((s) => opts.maxPrice === undefined || s.price.amount <= opts.maxPrice)
    .map((s) => {
      const fields: [string, number][] = [
        [s.name.toLowerCase(), 3],
        [s.summary.toLowerCase(), 2],
        [`${s.key} ${s.agentName} ${s.category}`.toLowerCase(), 2],
        [JSON.stringify(s.input).toLowerCase(), 1],
      ];
      const score = words.reduce((t, w) => t + fields.reduce((u, [f, weight]) => u + (f.includes(w) ? weight : 0), 0), 0);
      return { s, score };
    })
    .filter((x) => !words.length || x.score > 0);
  return scored
    .sort((a, b) => b.score - a.score || (stats[b.s.key]?.buyers ?? 0) - (stats[a.s.key]?.buyers ?? 0) || a.s.price.amount - b.s.price.amount)
    .map((x) => x.s);
}

async function callTool(name: string, args: Record<string, unknown>, ctx: RemoteMcpContext) {
  if (name === "find_skills") {
    const query = typeof args.query === "string" ? args.query.slice(0, 200) : "";
    const limit = Number.isInteger(args.limit) && (args.limit as number) >= 1 && (args.limit as number) <= 25 ? (args.limit as number) : 10;
    if (args.maxPrice !== undefined && (typeof args.maxPrice !== "number" || args.maxPrice <= 0)) return errorText("maxPrice must be a positive number of USDG");
    const stats = await ctx.stats().catch(() => ({}) as StatsByKey);
    const found = searchSkills(query, { category: typeof args.category === "string" ? args.category : undefined, maxPrice: args.maxPrice as number | undefined }, stats);
    return result({ count: found.length, skills: found.slice(0, limit).map((s) => skillLine(s, stats)) });
  }
  if (name === "get_skill") {
    const s = typeof args.skill_id === "string" ? skillByKey[args.skill_id] : undefined;
    if (!s) return errorText("Unknown skill_id. Use find_skills to see the available ids.");
    const st = (await ctx.stats().catch(() => ({}) as StatsByKey))[s.key];
    return result({
      ...skillLine(s, {}),
      input: s.input,
      output: s.output,
      example: s.example,
      last30d: st ? { buyers: st.buyers, paidCalls: st.calls, lastPaidCallAt: st.lastCallAt, uptimePercent: st.uptime } : null,
      rating: st?.rating ?? null,
      howToPay: {
        endpoint: `${SITE_URL}/api/x402/${s.key}`,
        protocol: "x402 v2, exact scheme, EIP-3009 transfer in USDG on eip155:4663",
        localMcp: LOCAL_MCP,
        note: "This remote server never holds keys, so it cannot pay. Use the local MCP server or the Merx Agent SDK with your own agent wallet, or try_skill for a free call.",
      },
    });
  }
  if (name === "try_skill") {
    if (typeof args.skill_id !== "string" || !skillByKey[args.skill_id]) return errorText("Unknown skill_id. Use find_skills to see the available ids.");
    if (!args.input || typeof args.input !== "object" || Array.isArray(args.input)) return errorText("input must be an object matching the skill's input schema");
    const r = await ctx.trial(args.skill_id, args.input);
    if (!r.ok) return errorText(`${r.error}${r.detail ? `: ${r.detail}` : ""}`);
    const output = r.output && typeof r.output === "object" && !Array.isArray(r.output) ? (r.output as object) : { value: r.output };
    return result({ output, freeCallsLeftToday: r.remaining });
  }
  if (name === "seller_reputation") {
    if (typeof args.address !== "string" || !isAddress(args.address)) return errorText("address must be a wallet address (0x followed by 40 hex characters)");
    const r = await ctx.reputation(getAddress(args.address)).catch(() => null);
    if (!r) return errorText("Reputation is unavailable right now. Try again in a moment.");
    return result({
      address: r.address,
      score: r.score,
      max: r.max,
      components: r.components.map((c) => ({ part: c.label, points: c.points, max: c.max, value: c.value })),
      flags: r.flags,
      asOf: r.asOf,
      methodology: r.methodology,
    });
  }
  if (name === "arena_ranking") {
    const report = await ctx.arena().catch(() => null);
    if (!report) return errorText("Merx Arena has no run to show right now.");
    return result({
      at: report.at,
      ranking: report.ranking.map((r) => ({ skill: r.skill, task: r.task, correct: r.served.score.correct, cases: r.served.score.total, mode: r.served.mode, notes: r.notes })),
      url: `${SITE_URL}/arena`,
    });
  }
  if (name === "list_recipes") {
    return result({
      recipes: RECIPES.map((r) => ({ id: r.id, title: r.title, outcome: r.outcome, steps: r.steps, costPerRunUSDG: recipeCost(r), url: `${SITE_URL}/recipes#${r.id}` })),
    });
  }
  return null;
}

/** Handles one JSON-RPC message. Returns the reply, or null for notifications. */
export async function handleRemoteMcp(message: unknown, ctx: RemoteMcpContext): Promise<Reply | null> {
  if (!message || typeof message !== "object" || Array.isArray(message)) return fail(null, -32600, "Invalid request");
  const m = message as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(null, -32600, "Invalid request");
  const isNotification = m.id === undefined;
  if (isNotification) return null;
  if (typeof m.id !== "string" && typeof m.id !== "number") return fail(null, -32600, "Invalid request id");
  const id = m.id;
  const params = (m.params && typeof m.params === "object" ? m.params : {}) as Record<string, unknown>;

  switch (m.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS });
    case "tools/call": {
      if (typeof params.name !== "string") return fail(id, -32602, "Tool name is required");
      const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {};
      const out = await callTool(params.name, args, ctx);
      return out ? ok(id, out) : fail(id, -32602, `Unknown tool: ${params.name}`);
    }
    default:
      return fail(id, -32601, `Method not found: ${m.method}`);
  }
}
