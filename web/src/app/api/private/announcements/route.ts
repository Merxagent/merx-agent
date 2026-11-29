import { listAnnouncements } from "@/lib/private-sales";
import { corsJson } from "@/lib/http";

// Public by design (ERC-5564): each entry is a one-time payment address and the key material its owner needs to
// recognise it. Without the seller's viewing key nobody can tell which entries belong to the same seller.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const from = new URL(request.url).searchParams.get("from") ?? undefined;
  const items = await listAnnouncements(from);
  return corsJson(200, { scheme: 1, items });
}
