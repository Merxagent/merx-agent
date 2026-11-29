import { visitorKey } from "@/lib/live/trial";
import { getRuntime } from "@/lib/live/runtime";
import { runStudio, validateDraft } from "@/lib/studio";
import { STUDIO_RUNS_PER_DAY, STUDIO_SKILLS, studioRunLimiter, studioSkillRunner } from "@/lib/studio-server";
import { jsonResponse } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** How many free test runs this visitor has left today. */
export async function GET(request: Request) {
  return jsonResponse(200, { perDay: STUDIO_RUNS_PER_DAY, remaining: studioRunLimiter.remaining(await visitorKey(request)) });
}

/** Runs a Studio agent once for free on small inputs, with real skills, and returns the decision log. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 16_384) return jsonResponse(413, { error: "The test is too large." });
  let body: { agent?: unknown; input?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { error: "Send JSON with an agent and an input." });
  }
  const draft = validateDraft(body.agent, STUDIO_SKILLS);
  if (!draft.ok) return jsonResponse(400, { error: draft.error });
  const input: Record<string, string> = {};
  const given = body.input && typeof body.input === "object" ? (body.input as Record<string, unknown>) : {};
  for (const field of draft.value.inputs) {
    const v = given[field];
    if (typeof v !== "string" || !v.trim()) return jsonResponse(400, { error: `Fill in the test input "${field}".` });
    input[field] = v;
  }
  const visitor = await visitorKey(request);
  const left = studioRunLimiter.take(visitor);
  if (left === null) return jsonResponse(429, { error: `You have used today's ${STUDIO_RUNS_PER_DAY} free test runs. They reset at 00:00 UTC.` });
  const result = await runStudio(draft.value, input, STUDIO_SKILLS, studioSkillRunner(() => getRuntime().context));
  if (result.outcome === "failed") studioRunLimiter.refund(visitor);
  return jsonResponse(200, { ...result, remaining: result.outcome === "failed" ? left + 1 : left });
}
