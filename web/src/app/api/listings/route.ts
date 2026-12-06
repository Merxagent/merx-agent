import { activeListings, removeListing, submitListing, type Submission } from "@/lib/listings";
import { getRuntime } from "@/lib/live/runtime";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };

async function body<T>(request: Request, max = 16_384): Promise<T | Response> {
  const raw = await request.text();
  if (raw.length > max) return Response.json({ error: "body_too_large" }, { status: 413, headers });
  try {
    return JSON.parse(raw) as T;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400, headers });
  }
}

/** Independent listings currently shown in the marketplace. */
export async function GET() {
  return Response.json({ listings: await activeListings() }, { headers });
}

/** Submit or update a listing. The pay-to wallet signs it, and the endpoint must quote a valid x402 payment. */
export async function POST(request: Request) {
  const sub = await body<Submission>(request);
  if (sub instanceof Response) return sub;
  const r = await submitListing(sub, { verifier: getRuntime().client }).catch((e: Error) => ({ ok: false as const, error: e.message || "store_unavailable" }));
  return r.ok ? Response.json({ ok: true, listing: r.listing }, { headers }) : Response.json({ error: r.error }, { status: 400, headers });
}

/** Remove a listing: { id, issued, signature } signed by its pay-to wallet. */
export async function DELETE(request: Request) {
  const b = await body<{ id: string; issued: string; signature: string }>(request, 2_048);
  if (b instanceof Response) return b;
  const r = await removeListing(String(b.id ?? ""), String(b.issued ?? ""), String(b.signature ?? ""), Date.now(), getRuntime().client).catch((e: Error) => ({ ok: false as const, error: e.message }));
  return r.ok ? Response.json({ ok: true }, { headers }) : Response.json({ error: r.error }, { status: 400, headers });
}
