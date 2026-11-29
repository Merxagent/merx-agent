import { JSON_HEADERS, networkJson } from "@/lib/catalog";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(networkJson(), null, 2), { headers: JSON_HEADERS });
}
