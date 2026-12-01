// One free trial call, shared by the website's trial route and the remote MCP server so both follow the same rules:
// small inputs only, a few calls per visitor per day, and a failed run is not counted.

import type { AiTier } from "./ai.ts";
import { asTier, LIVE_SKILLS, type LiveContext } from "./skills.ts";
import { prepareTrialInput, TRIAL_CALLS_PER_DAY, TrialLimiter } from "./trial.ts";

export const trialLimiter = new TrialLimiter();

/** Anything that hands out free calls: the per-visitor trial limiter, or a MERX holder's daily allowance. */
export interface FreeCalls {
  take(key: string): number | null;
  refund(key: string): void;
}

export type TrialOutcome =
  | { ok: true; output: unknown; remaining: number }
  | { ok: false; status: 400 | 404 | 429 | 500; error: string; detail?: string };

export async function runTrial(
  key: string,
  body: unknown,
  visitor: string,
  context: () => LiveContext,
  limiter: FreeCalls = trialLimiter,
  tier: AiTier = "trial",
  limitMessage = `You have used today's ${TRIAL_CALLS_PER_DAY} free calls. Paid calls work any time.`,
): Promise<TrialOutcome> {
  const live = LIVE_SKILLS[key];
  if (!live) return { ok: false, status: 404, error: "unknown_skill" };
  if (live.paidOnly) return { ok: false, status: 400, error: "paid_only", detail: "This skill sets up a paid subscription, so it has no free calls." };
  // Trial limits apply to the request as sent, before the skill fills in its own defaults.
  const trialInput = prepareTrialInput(key, body);
  if (!trialInput.ok) return { ok: false, status: 400, error: "trial_input_too_large", detail: `${trialInput.error} Paid calls have no such limit.` };
  const input = live.validate(trialInput.value);
  if (!input.ok) return { ok: false, status: 400, error: "invalid_input", detail: input.error };

  const left = limiter.take(visitor);
  if (left === null) return { ok: false, status: 429, error: "trial_limit_reached", detail: limitMessage };
  try {
    return { ok: true, output: await live.run(input.value as never, asTier(context(), tier)), remaining: left };
  } catch {
    limiter.refund(visitor);
    return { ok: false, status: 500, error: "skill_failed", detail: "The skill failed. This free call was not counted." };
  }
}
