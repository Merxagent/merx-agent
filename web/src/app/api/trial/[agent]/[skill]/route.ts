import { CORS_HEADERS } from "@merxagent/sdk/seller";
import { DailyCounter, holderAllowance, merxToken, verifyHolderPass } from "@/lib/holders";
import { getRuntime } from "@/lib/live/runtime";
import { LIVE_SKILLS } from "@/lib/live/skills";
import { TRIAL_CALLS_PER_DAY, visitorKey } from "@/lib/live/trial";
import { runTrial, trialLimiter as limiter } from "@/lib/live/trial-run";
import { privateContext, wantsPrivate } from "@/lib/buyer-privacy";
import { corsJson } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** MERX holders' free AI calls, counted per wallet per UTC day against what their holding allows. */
const holderCalls = new DailyCounter();
const PASS_HEADER = "x-merx-holder-pass";

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, "access-control-allow-headers": `content-type, ${PASS_HEADER}` } });
}

/** The holder behind a request and their allowance today, or null when there is no valid pass or no token yet. */
async function holderOf(request: Request) {
  if (!merxToken()) return null;
  const wallet = await verifyHolderPass(request.headers.get(PASS_HEADER), Date.now(), getRuntime().client);
  if (!wallet) return null;
  const allowance = await holderAllowance(wallet);
  return { key: wallet.toLowerCase(), allowance, remaining: holderCalls.remaining(wallet.toLowerCase(), allowance) };
}

/** How many free calls this visitor has left today, and, with a holder pass, their holder calls. */
export async function GET(request: Request, ctx: RouteContext<"/api/trial/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  if (!LIVE_SKILLS[`${agent}/${skill}`]) return corsJson(404, { error: "unknown_skill" });
  const holder = await holderOf(request);
  return corsJson(200, {
    perDay: TRIAL_CALLS_PER_DAY,
    remaining: limiter.remaining(await visitorKey(request)),
    holder: holder ? { perDay: holder.allowance, remaining: holder.remaining } : null,
  });
}

/**
 * Runs the skill for free on a small input. A visitor gets a few calls a day; a MERX holder with a valid pass uses
 * their own daily allowance first. No payment, no receipt.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/trial/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  const key = `${agent}/${skill}`;
  if (!LIVE_SKILLS[key]) return corsJson(404, { error: "unknown_skill" });

  const isPrivate = wantsPrivate(request);
  if (isPrivate && LIVE_SKILLS[key].needsAi) {
    return corsJson(400, { error: "private_mode_unavailable", detail: "This skill is answered by an AI model, so it cannot run in private mode." });
  }
  const context = () => (isPrivate ? privateContext(getRuntime().context) : getRuntime().context);
  const raw = await request.text();
  if (raw.length > 8_192) return corsJson(413, { error: "body_too_large" });
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return corsJson(400, { error: "invalid_json" });
  }
  const holder = await holderOf(request);
  if (holder && holder.remaining > 0) {
    const free = { take: (k: string) => holderCalls.take(k, holder.allowance), refund: (k: string) => holderCalls.refund(k) };
    const result = await runTrial(key, body, holder.key, context, free, "holder", "You have used today's holder calls.");
    if (!result.ok) return corsJson(result.status, { error: result.error, ...(result.detail ? { detail: result.detail } : {}) });
    return corsJson(200, result.output, { "x-holder-remaining": String(result.remaining) });
  }
  const result = await runTrial(key, body, await visitorKey(request), context);
  if (!result.ok) return corsJson(result.status, { error: result.error, ...(result.detail ? { detail: result.detail } : {}) });
  return corsJson(200, result.output, { "x-trial-remaining": String(result.remaining) });
}
