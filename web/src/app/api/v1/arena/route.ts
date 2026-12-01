import { readArena, readArenaHistory } from "@/lib/arena-report";
import { corsJson } from "@/lib/http";

// GET /api/v1/arena → Merx Arena's latest ranking with every case and answer, and each skill's score over past runs.
export const dynamic = "force-dynamic";

export async function GET() {
  const [report, history] = await Promise.all([readArena(), readArenaHistory()]);
  if (!report) return corsJson(404, { error: "no_run_yet", detail: "Merx Arena has not run yet." });
  return corsJson(200, { ...report, history: history.runs }, { "cache-control": "public, max-age=300" });
}
