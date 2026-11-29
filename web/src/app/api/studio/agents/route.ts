import { visitorKey } from "@/lib/live/trial";
import { validateDraft } from "@/lib/studio";
import { saveStudioAgent, STUDIO_SKILLS, studioSaveLimiter } from "@/lib/studio-server";
import { jsonResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Saves a Studio agent and returns its id. Saved agents are public and read-only; editing saves a new copy. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 16_384) return jsonResponse(413, { error: "The agent is too large." });
  let body: { agent?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonResponse(400, { error: "Send JSON with an agent." });
  }
  const draft = validateDraft(body.agent, STUDIO_SKILLS);
  if (!draft.ok) return jsonResponse(400, { error: draft.error });
  if (studioSaveLimiter.take(await visitorKey(request)) === null) return jsonResponse(429, { error: "You have saved 10 agents today. Try again tomorrow." });
  const agent = await saveStudioAgent(draft.value);
  return jsonResponse(201, { id: agent.id });
}
