import { writeArena } from "@/lib/arena-report";
import { writeEvalReport } from "@/lib/eval-report";
import { runArena } from "@/lib/live/arena";
import { getRuntime } from "@/lib/live/runtime";

// Runs Merx Arena: every benchmark set against the live skills and models, then stores the ranking shown on /arena
// (and the Warden and Pulse results on /methodology). Called weekly by the host's cron with the cron secret.
export const dynamic = "force-dynamic";
export const maxDuration = 900;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const ai = getRuntime().context.ai;
  if (!ai) return Response.json({ error: "ai_not_configured" }, { status: 409 });
  const report = await runArena({ ...ai, tier: "eval" });
  await writeArena(report);
  await writeEvalReport({ at: report.at, models: report.models, warden: report.warden, pulse: report.pulse });
  return Response.json({ at: report.at, models: report.models, ranking: report.ranking.map((e) => ({ skill: e.skill, served: e.served, other: e.other })) }, { headers: { "cache-control": "no-store" } });
}
