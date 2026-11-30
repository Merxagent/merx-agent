import { JSON_HEADERS } from "@/lib/catalog";
import { openApiDocument } from "@/lib/openapi";

// The OpenAPI description of the public API, linked from every page's head (rel="service-desc").
export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(openApiDocument(), null, 2), { headers: { ...JSON_HEADERS, "content-type": "application/openapi+json; charset=utf-8" } });
}
