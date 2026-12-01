// Server side of Merx Studio: the skill specs from the catalog, saved agents in the document store, daily limits for
// free test runs and saves, and a runner that executes one real skill under the free-trial input limits.

import { skillByKey } from "./data.ts";
import { asTrial, LIVE_SKILLS, type LiveContext } from "./live/skills.ts";
import { prepareTrialInput, TRIAL_MAX_TEXT, TrialLimiter } from "./live/trial.ts";
import { readJson, updateDoc } from "./store.ts";
import type { SkillSpec, StudioAgent, StudioDraft } from "./studio.ts";

/** Free test runs per visitor per day. Each run may call up to six skills. */
export const STUDIO_RUNS_PER_DAY = 8;
export const studioRunLimiter = new TrialLimiter(STUDIO_RUNS_PER_DAY, 400);
export const studioSaveLimiter = new TrialLimiter(10, 300);
/** Agents built from a sentence per visitor per day; each one asks an AI model. */
export const STUDIO_COMPOSE_PER_DAY = 6;
export const studioComposeLimiter = new TrialLimiter(STUDIO_COMPOSE_PER_DAY, 300);

/** Every live skill in the market, as Studio sees it: price, input fields and output fields. */
export const STUDIO_SKILLS: Record<string, SkillSpec> = Object.fromEntries(
  Object.keys(LIVE_SKILLS)
    // Paid-only skills set up subscriptions with a secret for the buyer, which has no place inside an agent's steps.
    .filter((key) => skillByKey[key] && !LIVE_SKILLS[key].paidOnly)
    .map((key) => [key, { price: skillByKey[key].price.amount, input: skillByKey[key].input, output: skillByKey[key].output }]),
);

/** Runs one skill for a Studio test, with the same small-input limits as a free trial call. Throws on any failure. */
export function studioSkillRunner(context: () => LiveContext) {
  return async (key: string, input: Record<string, unknown>) => {
    const live = LIVE_SKILLS[key];
    if (!live) throw new Error("This skill is not live right now.");
    if (live.paidOnly) throw new Error("This skill only runs as a paid call.");
    // Text handed on from an earlier step is often long; a test run trims it to the free-call size instead of failing.
    const trimmed = typeof input.text === "string" && input.text.length > TRIAL_MAX_TEXT ? { ...input, text: input.text.slice(0, TRIAL_MAX_TEXT) } : input;
    const small = prepareTrialInput(key, trimmed);
    if (!small.ok) throw new Error(small.error);
    const valid = live.validate(small.value);
    if (!valid.ok) throw new Error(`Input not accepted: ${valid.error}`);
    try {
      return await live.run(valid.value as never, asTrial(context()));
    } catch {
      throw new Error("The skill failed to answer. Try again in a moment.");
    }
  };
}

/** Runs one skill for a paid call of a hosted Studio agent: the skill's normal input limits, no trial limits. */
export function studioPaidRunner(context: () => LiveContext) {
  return async (key: string, input: Record<string, unknown>) => {
    const live = LIVE_SKILLS[key];
    if (!live) throw new Error("This skill is not live right now.");
    if (live.paidOnly) throw new Error("This skill only runs as a paid call.");
    const valid = live.validate(input);
    if (!valid.ok) throw new Error(`Input not accepted: ${valid.error}`);
    return live.run(valid.value as never, context());
  };
}

const ID = /^[a-z0-9]{10}$/;
export const isStudioId = (id: string) => ID.test(id);
const agentDoc = (id: string) => `studio/agents/${id}.json`;
const INDEX_DOC = "studio/index.json";
const KEEP_IN_INDEX = 300;

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

export async function saveStudioAgent(draft: StudioDraft): Promise<StudioAgent> {
  const agent: StudioAgent = { ...draft, id: newId(), createdAt: Date.now() };
  await updateDoc<StudioAgent | null>(agentDoc(agent.id), null, () => agent);
  await updateDoc<{ agents: { id: string; name: string; createdAt: number }[] }>(INDEX_DOC, { agents: [] }, (doc) => ({
    agents: [{ id: agent.id, name: agent.name, createdAt: agent.createdAt }, ...doc.agents].slice(0, KEEP_IN_INDEX),
  }));
  return agent;
}

export async function loadStudioAgent(id: string): Promise<StudioAgent | null> {
  if (!isStudioId(id)) return null;
  return readJson<StudioAgent | null>(agentDoc(id), null);
}

export async function recentStudioAgents(limit = 12) {
  return (await readJson<{ agents: { id: string; name: string; createdAt: number }[] }>(INDEX_DOC, { agents: [] })).agents.slice(0, limit);
}
