import { JSON_HEADERS } from "@/lib/catalog";
import { domainRegistrations } from "@/lib/erc8004";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(domainRegistrations(), null, 2), { headers: JSON_HEADERS });
}
