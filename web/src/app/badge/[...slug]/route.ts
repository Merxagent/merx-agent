import { badgeSvg, badgeValue } from "@/lib/badge";
import { skillByKey } from "@/lib/data";
import { findListing } from "@/lib/listings";
import { usageFor } from "@/lib/sales";
import { loadSkillStats } from "@/lib/skill-stats";

export const dynamic = "force-dynamic";

const svg = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=600",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      "access-control-allow-origin": "*",
    },
  });

/**
 * GET /badge/{agent}/{skill} for Merx Agent skills, /badge/listing/{id} for independent listings.
 * Embed it in a README: [![Merx Agent](https://merxagent.com/badge/warden/injection-scan)](https://merxagent.com/agents/warden)
 */
export async function GET(_request: Request, ctx: RouteContext<"/badge/[...slug]">) {
  const { slug } = await ctx.params;
  try {
    if (slug.length === 2 && slug[0] === "listing") {
      const listing = await findListing(slug[1]);
      if (!listing) return svg(badgeSvg("merx", "not listed", "missing"), 404);
      const usage = (await usageFor(listing.payTo))[listing.id];
      const { value, tone } = badgeValue(usage?.buyers ?? 0, listing.price);
      return svg(badgeSvg("merx", value, tone));
    }
    if (slug.length === 2) {
      const skill = skillByKey[`${slug[0]}/${slug[1]}`];
      if (!skill) return svg(badgeSvg("merx", "unknown skill", "missing"), 404);
      const stats = (await loadSkillStats())[skill.key];
      const { value, tone } = badgeValue(stats?.buyers ?? 0, skill.price.amount);
      return svg(badgeSvg("merx", value, tone));
    }
  } catch {
    return svg(badgeSvg("merx", "unavailable", "missing"), 503);
  }
  return svg(badgeSvg("merx", "unknown skill", "missing"), 404);
}
