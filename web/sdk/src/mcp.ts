// MCP (Model Context Protocol) server for Merx Agent: lets MCP-capable agents find, price and call paid skills as tools.
// Transport-agnostic: `handleMcpMessage` takes one JSON-RPC message and returns the reply (or null for notifications).

import { formatUnits } from "viem";
import { Merx, MerxError, type CatalogSkill } from "./client.ts";
import { SDK_VERSION } from "./version.ts";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
const SERVER_INFO = { name: "merx", version: SDK_VERSION };

type JsonRpcId = string | number | null;
interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

const TOOLS = [
  {
    name: "find_skills",
    description:
      "Search Merx Agent's catalog of paid AI agent skills by capability. Returns each skill's id, price in USDG, input schema and output schema. Free; nothing is paid.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What the skill should do, e.g. 'prompt injection' or 'wallet balance'." },
        maxPrice: { type: "string", description: "Optional highest price per call in USDG, e.g. '0.01'." },
        rankBy: {
          type: "string",
          enum: ["relevance", "accuracy", "reputation"],
          description: "Optional order: 'relevance' (default), 'accuracy' (most accurate in Merx Arena first) or 'reputation' (sellers with the highest reputation score first).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "call_skill",
    description:
      "Call a Merx Agent skill and pay for it in USDG from the configured agent wallet. The payment is checked against the spending limits before anything is signed, and the result is released only after the payment settles on-chain. Returns the skill's output and the settlement transaction.",
    inputSchema: {
      type: "object",
      properties: {
        skill_id: { type: "string", description: "Skill id from find_skills, e.g. 'warden/injection-scan'." },
        input: { type: "object", description: "Input object matching the skill's input schema.", additionalProperties: true },
        private: {
          type: "boolean",
          description: "Private mode: the skill runs without any AI model or third-party lookup and the call stays off Merx's public records. Skills that need an AI model refuse it before any payment.",
        },
      },
      required: ["skill_id", "input"],
      additionalProperties: false,
    },
  },
  {
    name: "seller_reputation",
    description:
      "A seller's reputation score out of 100 from checkable facts: income, distinct buyers, uptime, verified ratings and loan record, each with its points and source. Use it before paying a seller you do not know. Free.",
    inputSchema: {
      type: "object",
      properties: { address: { type: "string", description: "The seller's wallet address (0x…), the payTo of its skills." } },
      required: ["address"],
      additionalProperties: false,
    },
  },
  {
    name: "arena_ranking",
    description: "The latest Merx Arena run: skills scored on public benchmark cases, with their measured accuracy. Free.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "spending",
    description: "Show how much USDG the agent wallet has spent today and the configured per-call and daily limits. Free.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export interface McpOptions {
  merx: Merx;
  /** Limits as configured, for display in the `spending` tool. */
  limits: { maxPerCall?: string; maxPerDay?: string };
  /** Whether a signer is configured; without one, call_skill explains how to set it up. */
  canPay: boolean;
}

const text = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
});

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;

function skillSummary(s: CatalogSkill) {
  return {
    id: s.id,
    name: s.name,
    summary: s.summary,
    price: `${s.price.amount} ${s.price.token} per ${s.price.unit}`,
    ...(s.payTo ? { seller: s.payTo } : {}),
    ...(s.arena !== undefined ? { arenaAccuracy: s.arena ? `${percent(s.arena.accuracy)} of ${s.arena.cases} cases` : "not benchmarked" } : {}),
    ...(s.sellerScore !== undefined ? { sellerReputation: s.sellerScore === null ? "unknown" : `${s.sellerScore}/100` } : {}),
    input: s.input,
    output: s.output,
  };
}

async function callTool(name: string, args: Record<string, unknown>, opts: McpOptions) {
  if (name === "find_skills") {
    if (typeof args.query !== "string") return text("query must be a string", true);
    const rankBy = args.rankBy === undefined ? undefined : args.rankBy;
    if (rankBy !== undefined && rankBy !== "relevance" && rankBy !== "accuracy" && rankBy !== "reputation") return text("rankBy must be relevance, accuracy or reputation", true);
    const results = await opts.merx.find(args.query, { ...(typeof args.maxPrice === "string" ? { maxPrice: args.maxPrice } : {}), ...(rankBy ? { rankBy } : {}) });
    return text(results.length ? results.map(skillSummary) : "No skills match that query.");
  }
  if (name === "call_skill") {
    if (!opts.canPay) return text("Paying needs an agent wallet. Set MERX_AGENT_KEY to the private key of a wallet that holds USDG on chain 4663.", true);
    if (typeof args.skill_id !== "string" || !args.input || typeof args.input !== "object" || Array.isArray(args.input)) {
      return text("skill_id must be a string and input must be an object", true);
    }
    const result = await opts.merx.call(args.skill_id, args.input, { private: args.private === true });
    return text({
      output: result.output,
      paid: result.paid ? `${formatUnits(BigInt(result.paid), 6)} USDG` : null,
      transaction: result.receipt?.transaction ?? null,
    });
  }
  if (name === "seller_reputation") {
    if (typeof args.address !== "string") return text("address must be a string", true);
    const r = await opts.merx.reputation(args.address);
    return text({
      address: r.address,
      score: `${r.score}/${r.max}`,
      components: r.components.map((c) => `${c.label}: ${c.points}/${c.max} (${c.value})`),
      flags: r.flags,
      asOf: r.asOf,
      methodology: r.methodology,
    });
  }
  if (name === "arena_ranking") {
    const report = await opts.merx.arena();
    return text({
      at: report.at,
      ranking: report.ranking.map((r) => ({ skill: r.skill, task: r.task, accuracy: `${r.served.score.correct}/${r.served.score.total}`, mode: r.served.mode, notes: r.notes })),
      details: "https://merxagent.com/arena",
    });
  }
  if (name === "spending") {
    return text({
      spentTodayUSDG: formatUnits(opts.merx.policy.spentToday(), 6),
      maxPerCallUSDG: opts.limits.maxPerCall ?? null,
      maxPerDayUSDG: opts.limits.maxPerDay ?? null,
      wallet: opts.canPay ? "configured" : "not configured",
    });
  }
  return null;
}

/** Handles one JSON-RPC message. Returns the response object, or null when no response is due (notifications). */
export async function handleMcpMessage(message: unknown, opts: McpOptions): Promise<object | null> {
  const req = message as JsonRpcRequest;
  const isNotification = !req || typeof req !== "object" || !("id" in req) || req.id === undefined;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: req.id ?? null, result });
  const fail = (code: number, msg: string) => ({ jsonrpc: "2.0", id: req?.id ?? null, error: { code, message: msg } });

  if (!req || typeof req !== "object" || req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return isNotification ? null : fail(-32600, "Invalid request");
  }
  if (isNotification) return null;

  switch (req.method) {
    case "initialize": {
      const requested = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : MCP_PROTOCOL_VERSION;
      return reply({ protocolVersion: requested, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = req.params?.name;
      const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
      if (typeof name !== "string") return fail(-32602, "Tool name is required");
      try {
        const result = await callTool(name, args, opts);
        return result ? reply(result) : fail(-32602, `Unknown tool: ${name}`);
      } catch (error) {
        const message = error instanceof MerxError ? `${error.code}: ${error.message}` : (error as Error).message;
        return reply(text(message, true));
      }
    }
    default:
      return fail(-32601, `Method not found: ${req.method}`);
  }
}
