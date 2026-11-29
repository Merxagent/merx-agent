import { runEval } from "@/lib/live/eval";
import { getRuntime } from "@/lib/live/runtime";
import { writeEvalReport } from "@/lib/eval-report";

// Runs the published evaluation set against the live models and stores the report shown on /methodology.
// Costs a few dollars of model calls, so it runs only on request: POST with "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 900;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const ai = getRuntime().context.ai;
  if (!ai) return Response.json({ error: "ai_not_configured" }, { status: 409 });
  const report = await runEval({ ...ai, tier: "eval" });
  await writeEvalReport(report);
  return Response.json(
    { at: report.at, models: report.models, warden: { rules: report.warden.rules, hybrid: report.warden.hybrid }, pulse: { rules: report.pulse.rules, hybrid: report.pulse.hybrid } },
    { headers: { "cache-control": "no-store" } },
  );
}
