import { getRuntime } from "@/lib/live/runtime";
import { visitorKey } from "@/lib/live/trial";
import { runTrial } from "@/lib/live/trial-run";
import { handleRemoteMcp, SUPPORTED_VERSIONS } from "@/lib/remote-mcp";
import { loadSkillStats } from "@/lib/skill-stats";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });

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
  if (version && !SUPPORTED_VERSIONS.includes(version)) return json(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: `Unsupported MCP-Protocol-Version: ${version}` } });
  const raw = await request.text();
  if (raw.length > 32_768) return json(413, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } });
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  if (Array.isArray(message)) return json(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported" } });

  const visitor = await visitorKey(request);
  const reply = await handleRemoteMcp(message, {
    stats: () => loadSkillStats(),
    trial: (skill, input) => runTrial(skill, input, visitor, () => getRuntime().context),
  });
  if (!reply) return new Response(null, { status: 202, headers: CORS });
  return json(200, reply);
}
