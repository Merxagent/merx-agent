import { getRuntime } from "@/lib/live/runtime";
import { visitorKey } from "@/lib/live/trial";
import { runTrial } from "@/lib/live/trial-run";
import { readArena } from "@/lib/arena-report";
import { handleRemoteMcp, SUPPORTED_VERSIONS } from "@/lib/remote-mcp";
import { sellerReputation } from "@/lib/seller-reputation";
import { loadSkillStats } from "@/lib/skill-stats";
import { jsonResponse } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

/** Stateless server: no server-initiated stream and no sessions to end. */
export function GET() {
  return new Response("This MCP server is stateless. Send JSON-RPC messages with POST.", { status: 405, headers: { allow: "POST, OPTIONS", ...CORS } });
}
export const DELETE = GET;

/**
 * Streamable HTTP endpoint for MCP clients: POST one JSON-RPC message, get a JSON reply
 * (or 202 for notifications). Discovery and free trials only; this server never pays.
 */
export async function POST(request: Request) {
  const version = request.headers.get("mcp-protocol-version");
  if (version && !SUPPORTED_VERSIONS.includes(version)) return jsonResponse(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: `Unsupported MCP-Protocol-Version: ${version}` } }, CORS);
  const raw = await request.text();
  if (raw.length > 32_768) return jsonResponse(413, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, CORS);
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, CORS);
  }
  if (Array.isArray(message)) return jsonResponse(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported" } }, CORS);

  const visitor = await visitorKey(request);
  const reply = await handleRemoteMcp(message, {
    stats: () => loadSkillStats(),
    trial: (skill, input) => runTrial(skill, input, visitor, () => getRuntime().context),
    reputation: (address) => sellerReputation(address),
    arena: () => readArena(),
  });
  if (!reply) return new Response(null, { status: 202, headers: CORS });
  return jsonResponse(200, reply, CORS);
}
