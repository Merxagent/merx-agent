import { catalogJson, JSON_HEADERS } from "@/lib/catalog";
import { activeListings, type Listing } from "@/lib/listings";
import { liveStatus } from "@/lib/live/runtime";
import { SITE_URL } from "@/lib/site";
import { loadSkillStats } from "@/lib/skill-stats";

// Merx Agent's own skills plus independent listings; refreshed at most once a minute.
export const revalidate = 60;

function listingJson(l: Listing) {
  return {
    id: `independent/${l.id}`,
    name: l.name,
    summary: l.summary,
    category: l.category,
    agent: l.id,
    operator: "independent",
    live: true,
    price: { amount: l.price, token: "USDG", unit: "call" },
    endpoint: l.endpoint,
    network: "eip155:4663",
    input: l.input,
    output: l.output,
    example: { input: l.sampleInput },
    payTo: l.payTo,
    links: { html: `${SITE_URL}/listing/${l.id}` },
  };
}

export async function GET() {
  const base = catalogJson();
  const [listings, stats] = await Promise.all([activeListings().catch(() => []), loadSkillStats().catch(() => null)]);
  const independent = listings.map(listingJson);
  // Trust signals from settled payments and recorded checks, so agents can compare skills before paying.
  const withStats = (id: string) => {
    const s = stats?.[id];
    return s ? { last30d: { buyers: s.buyers, paidCalls: s.calls, lastPaidCallAt: s.lastCallAt, uptimePercent: s.uptime }, rating: s.rating } : {};
  };
  // Merx's own skills are paid to the treasury: its address is the seller whose reputation they carry.
  const payTo = liveStatus().payTo ?? undefined;
  const skills = [...base.skills.map((s) => ({ ...s, operator: "merx", ...(payTo ? { payTo } : {}), ...withStats(s.id) })), ...independent];
  return new Response(JSON.stringify({ ...base, count: skills.length, skills }, null, 2), { headers: JSON_HEADERS });
}
