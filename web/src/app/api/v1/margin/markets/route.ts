import { corsJson } from "@/lib/http";
import { loadMarkets, MARKETS_DOC } from "@/lib/margin-listed";
import { readJson } from "@/lib/store";

// GET /api/v1/margin/markets → the Morpho-listed USDG markets for Robinhood stock tokens that Margin works with, each
// confirmed on chain, with the date Merx first saw Morpho list it.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [markets, doc] = await Promise.all([loadMarkets(), readJson<{ refreshedAt: number | null }>(MARKETS_DOC, { refreshedAt: null })]);
    return corsJson(
      200,
      {
        source: "Morpho's listed markets (api.morpho.org), each confirmed on Robinhood Chain: USDG loan, the named collateral, and Robinhood's stock-token beacon",
        refreshedAt: doc.refreshedAt ? new Date(doc.refreshedAt).toISOString() : null,
        count: markets.length,
        markets: markets.map((m) => ({ ...m, link: `https://app.morpho.org/robinhood/market/${m.id}` })),
      },
      { "cache-control": "public, max-age=300" },
    );
  } catch {
    return corsJson(503, { error: "store_unavailable", detail: "Try again in a moment." });
  }
}
