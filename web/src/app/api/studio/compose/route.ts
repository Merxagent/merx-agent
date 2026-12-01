import { skillByKey } from "@/lib/data";
import { jsonResponse } from "@/lib/http";
import { getRuntime } from "@/lib/live/runtime";
import { asTrial } from "@/lib/live/skills";
import { visitorKey } from "@/lib/live/trial";
import { composeAgent, type ComposeSkill } from "@/lib/studio-compose";
import { STUDIO_COMPOSE_PER_DAY, STUDIO_SKILLS, studioComposeLimiter } from "@/lib/studio-server";

// POST { sentence } → a Studio agent assembled from the market's skills, to test and edit before selling. Free, a few
// times a day per visitor, on the free AI budget.
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const SKILLS: Record<string, ComposeSkill> = Object.fromEntries(
  Object.entries(STUDIO_SKILLS).map(([key, spec]) => [key, { ...spec, name: `${skillByKey[key].agentName} · ${skillByKey[key].name}`, summary: skillByKey[key].summary }]),
);

export async function GET(request: Request) {
  return jsonResponse(200, { perDay: STUDIO_COMPOSE_PER_DAY, remaining: studioComposeLimiter.remaining(await visitorKey(request)) });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 2_048) return jsonResponse(413, { error: "too_large", detail: "Send one sentence." });
  let sentence: unknown;
  try {
    sentence = (JSON.parse(raw) as { sentence?: unknown }).sentence;
  } catch {
    return jsonResponse(400, { error: "invalid_json", detail: "Send JSON with a sentence." });
  }
  if (typeof sentence !== "string") return jsonResponse(400, { error: "invalid_sentence", detail: "Send JSON with a sentence." });
  const visitor = await visitorKey(request);
  const left = studioComposeLimiter.take(visitor);
  if (left === null) return jsonResponse(429, { error: "daily_limit", detail: `You have used today's ${STUDIO_COMPOSE_PER_DAY} builds from a sentence. They reset at 00:00 UTC.` });
  const result = await composeAgent(sentence, asTrial(getRuntime().context).ai, SKILLS);
  if (!result.ok) {
    // Only a sentence the model actually worked on uses up a build.
    if (result.status !== 422) studioComposeLimiter.refund(visitor);
    return jsonResponse(result.status, { error: result.error, detail: result.detail, remaining: result.status !== 422 ? left + 1 : left });
  }
  return jsonResponse(200, { ...result, remaining: left });
}
