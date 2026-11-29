import { CORS_HEADERS } from "@merxagent/sdk/seller";
import { getRuntime } from "@/lib/live/runtime";
import { LIVE_SKILLS } from "@/lib/live/skills";
import { TRIAL_CALLS_PER_DAY, visitorKey } from "@/lib/live/trial";
import { runTrial, trialLimiter as limiter } from "@/lib/live/trial-run";
import { corsJson } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** How many free calls this visitor has left today. */
export async function GET(request: Request, ctx: RouteContext<"/api/trial/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  if (!LIVE_SKILLS[`${agent}/${skill}`]) return corsJson(404, { error: "unknown_skill" });
  return corsJson(200, { perDay: TRIAL_CALLS_PER_DAY, remaining: limiter.remaining(await visitorKey(request)) });
}

/** Runs the skill for free on a small input, a few times a day. No payment, no receipt. */
export async function POST(request: Request, ctx: RouteContext<"/api/trial/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  const key = `${agent}/${skill}`;
  if (!LIVE_SKILLS[key]) return corsJson(404, { error: "unknown_skill" });

  const raw = await request.text();
  if (raw.length > 8_192) return corsJson(413, { error: "body_too_large" });
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return corsJson(400, { error: "invalid_json" });
  }
  const result = await runTrial(key, body, await visitorKey(request), () => getRuntime().context);
  if (!result.ok) return corsJson(result.status, { error: result.error, ...(result.detail ? { detail: result.detail } : {}) });
  return corsJson(200, result.output, { "x-trial-remaining": String(result.remaining) });
}
