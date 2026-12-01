import { checkSkills, recordSample } from "@/lib/health";
import { recheckListings } from "@/lib/listings";
import { marginJob } from "@/lib/margin-job";
import { syncOnchain } from "@/lib/onchain";
import { getRuntime, liveStatus } from "@/lib/live/runtime";
import { SITE_URL } from "@/lib/site";

// Called by a cron job on the host every 10 minutes (see README). Safe to call more often: samples closer than
// four minutes apart are ignored. With CRON_SECRET set, callers must send "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = await checkSkills(SITE_URL, liveStatus().payTo);
  const block = await getRuntime()
    .client.getBlock()
    .catch(() => null);
  results.chain = !!block && Date.now() / 1000 - Number(block.timestamp) < 120;
  const recorded = await recordSample(results).catch((e: Error) => {
    throw new Error(`could not store the sample: ${e.message}`);
  });
  // Independent listings are re-checked on every recorded sample; ones that keep failing drop out of the catalog.
  const listings = recorded ? await recheckListings().catch(() => null) : null;
  // The public on-chain record (MerxRegistry and private-sale announcements) is written on the same schedule.
  const onchain = recorded ? await syncOnchain().catch((e: Error) => ({ error: e.message })) : null;
  // Margin: new Morpho-listed stock markets, and alerts for watched loans.
  const margin = recorded ? await marginJob().catch((e: Error) => ({ error: e.message })) : null;
  return Response.json({ recorded, results, listings, onchain, margin }, { headers: { "cache-control": "no-store" } });
}
