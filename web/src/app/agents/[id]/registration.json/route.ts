import { JSON_HEADERS } from "@/lib/catalog";
import { agentById, agents } from "@/lib/data";
import { registrationJson } from "@/lib/erc8004";

// The ERC-8004 registration file each house agent's on-chain identity points to.
export const dynamicParams = false;

export function generateStaticParams() {
  return agents.map((a) => ({ id: a.id }));
}

export async function GET(_request: Request, ctx: RouteContext<"/agents/[id]/registration.json">) {
  const { id } = await ctx.params;
  const agent = agentById[id];
  if (!agent) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: JSON_HEADERS });
  return new Response(JSON.stringify(registrationJson(agent), null, 2), { headers: JSON_HEADERS });
}
