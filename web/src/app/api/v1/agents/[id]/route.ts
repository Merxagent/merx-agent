import { agentById, agentJson, JSON_HEADERS, NOTICE } from "@/lib/catalog";
import { agents } from "@/lib/data";

export const dynamicParams = false;

export function generateStaticParams() {
  return agents.map((a) => ({ id: a.id }));
}

export async function GET(_request: Request, ctx: RouteContext<"/api/v1/agents/[id]">) {
  const { id } = await ctx.params;
  const agent = agentById[id];
  if (!agent) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: JSON_HEADERS });
  return new Response(JSON.stringify({ notice: NOTICE, agent: agentJson(agent) }, null, 2), {
    headers: JSON_HEADERS,
  });
}
