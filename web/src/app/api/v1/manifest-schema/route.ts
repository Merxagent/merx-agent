import { JSON_HEADERS, manifestSchemaJson } from "@/lib/catalog";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(manifestSchemaJson(), null, 2), {
    headers: { ...JSON_HEADERS, "content-type": "application/schema+json; charset=utf-8" },
  });
}
