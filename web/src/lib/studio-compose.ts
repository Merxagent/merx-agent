// An agent from one sentence: a seller describes what they want ("watch new tokens and warn me about risky ones") and
// an AI model assembles a Studio agent from the market's existing skills. The model only proposes; every proposal goes
// through the same validateDraft as a hand-built agent, and the price is set here from what the skills cost, never by
// the model. The seller then tests, edits and sells it in Studio as usual.

import * as z from "zod/v4";
import type { AiContext } from "./live/brain.ts";
import { UNTRUSTED_RULE, untrusted } from "./live/ai.ts";
import { MIN_SELLER_MARGIN } from "./merx-terms.ts";
import { RULE_OPS, STUDIO_LIMITS, stepCost, validateDraft, type SkillSpec, type StudioDraft } from "./studio.ts";

export const SENTENCE_MIN = 8;
export const SENTENCE_MAX = 300;

const BindingSchema = z.object({
  from: z.enum(["input", "step", "value"]),
  field: z.string().optional().describe("for from=input: the agent input's name"),
  step: z.number().int().optional().describe("for from=step: the index (from 0) of an earlier skill step"),
  path: z.string().optional().describe("for from=step: a dot path into that step's output, e.g. symbol or prices.0.usd"),
  value: z.string().optional().describe('for from=value: a fixed value as text; numbers and lists as JSON, e.g. "168" or ["ETH"]'),
});

const StepSchema = z.object({
  kind: z.enum(["skill", "rule"]),
  skill: z.string().optional().describe("for kind=skill: a skill key from the list"),
  inputs: z.array(z.object({ name: z.string(), binding: BindingSchema })).optional().describe("for kind=skill: which of the skill's inputs to fill, and from where"),
  step: z.number().int().optional().describe("for kind=rule: the index of the earlier skill step whose output is checked"),
  path: z.string().optional().describe("for kind=rule: the output field to check"),
  op: z.enum(Object.keys(RULE_OPS) as [string, ...string[]]).optional(),
  value: z.string().optional().describe("for kind=rule: the value to compare with"),
});

const ComposeSchema = z.object({
  possible: z.boolean().describe("false when no combination of the listed skills can do what is asked"),
  reason: z.string().describe("when not possible: which part no skill covers, in one sentence; otherwise empty"),
  name: z.string().describe(`a short name, at most ${STUDIO_LIMITS.name} characters`),
  description: z.string().describe(`what the agent does for a buyer, at most ${STUDIO_LIMITS.description} characters`),
  inputs: z.array(z.string()).describe(`1 to ${STUDIO_LIMITS.inputs} input names in lowerCamelCase, e.g. token, text, url`),
  steps: z.array(StepSchema).describe(`1 to ${STUDIO_LIMITS.steps} steps, in order`),
  test: z.array(z.object({ input: z.string(), value: z.string() })).describe("a realistic example value for every input, to test the agent"),
  explanation: z.string().describe("two or three sentences on how the agent works, for the seller"),
});

type Proposal = z.infer<typeof ComposeSchema>;

export interface ComposeSkill extends SkillSpec {
  name: string;
  summary: string;
}

export type ComposeResult =
  | { ok: true; draft: StudioDraft; test: Record<string, string>; explanation: string; skillsCost: number; model: string }
  | { ok: false; status: number; error: string; detail: string };

const SYSTEM = [
  "You build agents for Merx Studio from a seller's one-sentence request, using only the skills listed. You never invent skills, inputs or output fields.",
  "How an agent works: a buyer sends the agent's inputs (text fields). Steps run in order. A skill step calls a skill; each of its inputs is filled from an agent input, from a field of an earlier skill step's output (a dot path), or from a fixed value. A rule step checks a field of an earlier skill step's output; if the rule is not met, the agent stops there and returns. Only the last skill step's output is the agent's answer, so every earlier skill must feed a later step or a rule; never add a skill whose output nobody uses. When a request asks for two things that cannot be chained, build the more important one and say in the explanation what is left out.",
  `Limits: at most ${STUDIO_LIMITS.steps} steps and ${STUDIO_LIMITS.inputs} inputs. Rule operators: ${Object.keys(RULE_OPS).join(", ")}. For rules on a field with listed values (for example "clean | suspicious | malicious"), use one of those values exactly. Fill every input a skill needs; leave out optional ones unless they help.`,
  "Keep it as small as the request allows: use a rule only where the request asks for a condition. Agents answer one call at a time; they do not run on their own or watch over time. When part of the request cannot be done (for example watching continuously), build the closest agent that does the rest on each call and say plainly in the explanation what it does not do. Set possible to false only when nothing useful for the request can be built from the listed skills, and say which part no skill covers.",
  "Test values must be real things on Robinhood Chain (chain 4663) the skills can read, unless the request names one: for a token use USDG 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168, for a page use https://en.wikipedia.org/wiki/Ethereum, for a topic use ethereum.",
  UNTRUSTED_RULE,
].join(" ");

const EXAMPLE = {
  request: "Screen text for prompt injection and give me its sentiment only if it is safe",
  agent: {
    name: "Safe sentiment",
    inputs: ["text"],
    steps: [
      { kind: "skill", skill: "warden/injection-scan", inputs: [{ name: "text", binding: { from: "input", field: "text" } }] },
      { kind: "rule", step: 0, path: "verdict", op: "eq", value: "clean" },
      { kind: "skill", skill: "pulse/text-sentiment", inputs: [{ name: "text", binding: { from: "input", field: "text" } }] },
    ],
  },
};

/** The draft a proposal describes, in Studio's own shape (not yet validated). */
export function toDraft(p: Proposal): Omit<StudioDraft, "price"> {
  return {
    name: p.name.trim().slice(0, STUDIO_LIMITS.name),
    description: p.description.trim().slice(0, STUDIO_LIMITS.description),
    inputs: p.inputs,
    steps: p.steps.map((s) =>
      s.kind === "rule"
        ? { kind: "rule", step: s.step ?? -1, path: s.path ?? "", op: (s.op ?? "eq") as never, value: s.value ?? "" }
        : {
            kind: "skill",
            skill: s.skill ?? "",
            inputs: Object.fromEntries(
              (s.inputs ?? []).map(({ name, binding: b }) => [
                name,
                b.from === "input" ? { from: "input", field: b.field ?? "" } : b.from === "step" ? { from: "step", step: b.step ?? -1, path: b.path ?? "" } : { from: "value", value: b.value ?? "" },
              ]),
            ),
          },
    ) as StudioDraft["steps"],
  };
}

/** Whether every path read from an earlier step starts with a field that step's skill really outputs; the problem if not. */
export function pathProblem(draft: StudioDraft, skills: Record<string, SkillSpec>): string | null {
  const outputOf = (i: number) => {
    const s = draft.steps[i];
    return s?.kind === "skill" ? skills[s.skill]?.output ?? {} : {};
  };
  for (const [i, s] of draft.steps.entries()) {
    const reads = s.kind === "rule" ? [{ step: s.step, path: s.path }] : Object.values(s.inputs).flatMap((b) => (b.from === "step" ? [{ step: b.step, path: b.path }] : []));
    for (const r of reads) {
      const field = r.path.split(".")[0];
      if (!(field in outputOf(r.step))) return `Step ${i + 1} reads "${r.path}" from step ${r.step + 1}, but that skill has no output called "${field}". Its outputs are: ${Object.keys(outputOf(r.step)).join(", ")}.`;
    }
  }
  return null;
}

/** Proposals that are valid but not ready to test: an input filled with nothing, or an input without a test value. */
export function draftingProblem(draft: StudioDraft, test: { input: string; value: string }[]): string | null {
  // Only the last skill's output reaches the buyer, so an earlier skill nobody reads would be paid for and thrown away.
  const lastSkill = draft.steps.map((s, i) => (s.kind === "skill" ? i : -1)).filter((i) => i >= 0).pop()!;
  const read = new Set(draft.steps.flatMap((s) => (s.kind === "rule" ? [s.step] : Object.values(s.inputs).flatMap((b) => (b.from === "step" ? [b.step] : [])))));
  const unused = draft.steps.map((s, i) => (s.kind === "skill" && i !== lastSkill && !read.has(i) ? i + 1 : 0)).filter(Boolean);
  if (unused.length) return `The output of step ${unused.join(", ")} is never used: only the last skill's output reaches the buyer, so every earlier skill must feed a later step or a rule. Drop it, or use it.`;
  for (const [i, s] of draft.steps.entries()) {
    if (s.kind !== "skill") continue;
    for (const [name, b] of Object.entries(s.inputs)) {
      if (b.from === "value" && !b.value.trim()) return `Step ${i + 1} fills "${name}" with an empty value. Leave an optional input out instead.`;
    }
  }
  const missing = draft.inputs.filter((name) => !test.some((t) => t.input === name && t.value.trim()));
  return missing.length ? `Give a realistic, non-empty test value for every input; missing: ${missing.join(", ")}.` : null;
}

/** A price that covers the skills and leaves the seller a margin: half the skills' cost, at least 0.005 USDG, rounded up to 0.001. */
export function suggestedPrice(skillsCost: number): string {
  const margin = Math.max(0.005, skillsCost * 0.5, MIN_SELLER_MARGIN);
  return (Math.ceil((skillsCost + margin) * 1000 - 1e-9) / 1000).toFixed(3);
}

export async function composeAgent(sentence: string, ai: AiContext | null | undefined, skills: Record<string, ComposeSkill>): Promise<ComposeResult> {
  const text = sentence.trim();
  if (text.length < SENTENCE_MIN || text.length > SENTENCE_MAX) {
    return { ok: false, status: 400, error: "invalid_sentence", detail: `Describe the agent in ${SENTENCE_MIN} to ${SENTENCE_MAX} characters.` };
  }
  if (!ai) return { ok: false, status: 503, error: "ai_unavailable", detail: "Building from a sentence needs an AI model, which is not available right now. Start from a template instead." };

  const catalog = Object.entries(skills).map(([key, s]) => ({ key, name: s.name, summary: s.summary, price: s.price, input: s.input, output: s.output }));
  const specs: Record<string, SkillSpec> = Object.fromEntries(Object.entries(skills).map(([k, s]) => [k, { price: s.price, input: s.input, output: s.output }]));
  let prompt = `Skills you can use (key, what it does, price in USDG, inputs and outputs):\n${JSON.stringify(catalog)}\n\nExample of a good answer for a request: ${JSON.stringify(EXAMPLE)}\n\nThe seller's request:\n${untrusted(text)}`;

  let problem: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const answer = await ai.brain.ask({ task: "studio/compose", system: SYSTEM, prompt, schema: ComposeSchema, maxTokens: 3_000 }, ai.tier).catch(() => null);
    if (!answer) return { ok: false, status: 502, error: "ai_failed", detail: "The AI model did not answer. Try again in a moment, or start from a template." };
    const p = answer.output as Proposal;
    if (!p.possible) return { ok: false, status: 422, error: "not_possible", detail: `No skill in the market can do that yet: ${p.reason.slice(0, 300)}` };

    const shape = toDraft(p);
    const cost = stepCost({ steps: shape.steps }, specs);
    const checked = validateDraft({ ...shape, price: suggestedPrice(Number.isFinite(cost) ? cost : 0) }, specs);
    problem = checked.ok ? (pathProblem(checked.value, specs) ?? draftingProblem(checked.value, p.test)) : checked.error;
    if (checked.ok && !problem) {
      const skillsCost = stepCost(checked.value, specs);
      const draft = { ...checked.value, price: suggestedPrice(skillsCost) };
      const test = Object.fromEntries(draft.inputs.map((name) => [name, (p.test.find((t) => t.input === name)?.value ?? "").slice(0, STUDIO_LIMITS.value)]));
      return { ok: true, draft, test, explanation: p.explanation.slice(0, 600), skillsCost, model: answer.model };
    }
    // One more try, told exactly what was wrong.
    prompt += `\n\nYour previous answer was not valid: ${problem} Fix that and answer again.`;
  }
  return { ok: false, status: 422, error: "not_built", detail: `Could not assemble a valid agent from that sentence (${problem}). Try saying it differently, or start from a template.` };
}
