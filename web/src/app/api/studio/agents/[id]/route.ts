import { loadStudioAgent } from "@/lib/studio-server";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: RouteContext<"/api/studio/agents/[id]">) {
  const { id } = await ctx.params;
  const agent = await loadStudioAgent(id);
  return new Response(JSON.stringify(agent ?? { error: "No Studio agent with that id." }), {
    status: agent ? 200 : 404,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=60" },
  });
}
