import { agentCardJson, JSON_HEADERS } from "@/lib/catalog";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(agentCardJson(), null, 2), { headers: JSON_HEADERS });
}
