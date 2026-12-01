// Merx Studio: agents assembled without code from the market's own skills, joined by simple rules.
// This module is pure (no I/O): it validates a definition, runs it step by step through a caller-supplied skill
// runner and writes a decision log, and turns a definition into seller code. The API routes wire it to real skills.

export type Binding =
  | { from: "input"; field: string }
  | { from: "step"; step: number; path: string }
  | { from: "value"; value: string };

export type RuleOp = "eq" | "neq" | "gt" | "lt" | "contains" | "not_contains";

export type StudioStep =
  | { kind: "skill"; skill: string; inputs: Record<string, Binding> }
  | { kind: "rule"; step: number; path: string; op: RuleOp; value: string };

export interface StudioDraft {
  name: string;
  description: string;
  /** What a buyer pays per call, in USDG, as a decimal string. */
  price: string;
  /** Names of the text fields a caller sends, e.g. ["text"]. */
  inputs: string[];
  steps: StudioStep[];
}

export interface StudioAgent extends StudioDraft {
  id: string;
  createdAt: number;
}

export interface SkillSpec {
  price: number;
  input: Record<string, string>;
  output: Record<string, string>;
}

export const STUDIO_LIMITS = { steps: 6, inputs: 3, name: 48, description: 280, value: 500 } as const;

export const RULE_OPS: Record<RuleOp, string> = {
  eq: "is",
  neq: "is not",
  gt: "is more than",
  lt: "is less than",
  contains: "contains",
  not_contains: "does not contain",
};

type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

const FIELD = /^[a-z][a-zA-Z0-9_]{0,31}$/;
const PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,5}$/;
const PRICE = /^(0|[1-9]\d{0,5})(\.\d{1,6})?$/;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Checks a definition sent by a browser. Everything is re-checked here; nothing from the client is trusted. */
export function validateDraft(raw: unknown, skills: Record<string, SkillSpec>): Validation<StudioDraft> {
  if (!isObject(raw)) return { ok: false, error: "The agent must be a JSON object." };
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name || name.length > STUDIO_LIMITS.name) return { ok: false, error: `Give the agent a name of 1 to ${STUDIO_LIMITS.name} characters.` };
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (description.length > STUDIO_LIMITS.description) return { ok: false, error: `Keep the description under ${STUDIO_LIMITS.description} characters.` };
  const price = typeof raw.price === "string" ? raw.price.trim() : "";
  if (!PRICE.test(price) || Number(price) <= 0) return { ok: false, error: "Set a price per call in USDG, for example 0.02." };

  const inputs = Array.isArray(raw.inputs) ? raw.inputs : [];
  if (!inputs.length || inputs.length > STUDIO_LIMITS.inputs || !inputs.every((f) => typeof f === "string" && FIELD.test(f)) || new Set(inputs).size !== inputs.length)
    return { ok: false, error: `Name 1 to ${STUDIO_LIMITS.inputs} input fields with letters and numbers, for example "text".` };

  const steps = Array.isArray(raw.steps) ? raw.steps : [];
  if (!steps.length) return { ok: false, error: "Add at least one skill." };
  if (steps.length > STUDIO_LIMITS.steps) return { ok: false, error: `An agent can have up to ${STUDIO_LIMITS.steps} steps.` };

  const out: StudioStep[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const where = `Step ${i + 1}`;
    if (!isObject(s)) return { ok: false, error: `${where} is not valid.` };
    const earlierSkill = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < i && out[n]?.kind === "skill";
    if (s.kind === "skill") {
      const spec = typeof s.skill === "string" ? skills[s.skill] : undefined;
      if (!spec) return { ok: false, error: `${where} uses a skill that is not in the market.` };
      const bindings = isObject(s.inputs) ? s.inputs : {};
      const clean: Record<string, Binding> = {};
      for (const [field, b] of Object.entries(bindings)) {
        if (!(field in spec.input)) return { ok: false, error: `${where}: ${s.skill} has no input called "${field}".` };
        if (!isObject(b)) return { ok: false, error: `${where}: "${field}" is not connected.` };
        if (b.from === "input" && typeof b.field === "string" && inputs.includes(b.field)) clean[field] = { from: "input", field: b.field };
        else if (b.from === "step" && earlierSkill(b.step) && typeof b.path === "string" && PATH.test(b.path)) clean[field] = { from: "step", step: b.step as number, path: b.path };
        else if (b.from === "value" && typeof b.value === "string" && b.value.length <= STUDIO_LIMITS.value) clean[field] = { from: "value", value: b.value };
        else return { ok: false, error: `${where}: "${field}" must come from an input, an earlier step or a fixed value.` };
      }
      if (!Object.keys(clean).length) return { ok: false, error: `${where}: connect at least one input of ${s.skill}.` };
      out.push({ kind: "skill", skill: s.skill as string, inputs: clean });
    } else if (s.kind === "rule") {
      if (!earlierSkill(s.step)) return { ok: false, error: `${where}: a rule must check the output of an earlier skill.` };
      if (typeof s.path !== "string" || !PATH.test(s.path)) return { ok: false, error: `${where}: pick the output field to check.` };
      if (typeof s.op !== "string" || !(s.op in RULE_OPS)) return { ok: false, error: `${where}: pick how to compare.` };
      if (typeof s.value !== "string" || s.value.length > STUDIO_LIMITS.value) return { ok: false, error: `${where}: the value to compare with is too long.` };
      out.push({ kind: "rule", step: s.step as number, path: s.path, op: s.op as RuleOp, value: s.value });
    } else return { ok: false, error: `${where} must be a skill or a rule.` };
  }
  if (out[out.length - 1].kind !== "skill" && !out.some((s) => s.kind === "skill")) return { ok: false, error: "Add at least one skill." };
  return { ok: true, value: { name, description, price, inputs: inputs as string[], steps: out } };
}

/** Reads a dotted path such as "verdict" or "prices.0.usd" from a step's output. */
export function readPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** A fixed value typed in the builder: numbers, booleans, arrays and objects are read as JSON, anything else as text. */
export function parseFixed(value: string): unknown {
  const t = value.trim();
  if (/^(-?\d+(\.\d+)?|true|false|null|\[.*\]|\{.*\})$/s.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      return value;
    }
  }
  return value;
}

/** A value as rule text: strings as they are, anything else as JSON. Never throws, whatever a skill returned. */
export function ruleText(v: unknown): string {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v ?? null) ?? "null";
  } catch {
    return "";
  }
}

/** A value as a rule number: numbers, and strings that hold one. Anything else (objects, booleans, "") is NaN. */
export function ruleNumber(v: unknown): number {
  return typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
}

export function checkRule(actual: unknown, op: RuleOp, expected: string): boolean {
  const a = ruleText(actual);
  const n = ruleNumber(actual);
  switch (op) {
    case "eq":
      return a.toLowerCase() === expected.trim().toLowerCase();
    case "neq":
      return a.toLowerCase() !== expected.trim().toLowerCase();
    case "gt":
      return Number.isFinite(n) && n > Number(expected);
    case "lt":
      return Number.isFinite(n) && n < Number(expected);
    case "contains":
      return a.toLowerCase().includes(expected.trim().toLowerCase());
    case "not_contains":
      return !a.toLowerCase().includes(expected.trim().toLowerCase());
  }
}

export interface LogEntry {
  index: number;
  kind: "skill" | "rule";
  label: string;
  status: "ok" | "error" | "pass" | "skip";
  ms: number;
  input?: unknown;
  output?: unknown;
  detail?: string;
  price?: number;
}

export interface RunResult {
  outcome: "done" | "stopped" | "failed";
  log: LogEntry[];
  output: unknown;
  /** What the skills that ran would have cost as paid calls, in USDG. */
  cost: number;
}

/** Runs a definition. `run` executes one skill and throws on failure; `clock` is injectable for tests. */
export async function runStudio(
  draft: StudioDraft,
  input: Record<string, string>,
  skills: Record<string, SkillSpec>,
  run: (skill: string, input: Record<string, unknown>) => Promise<unknown>,
  clock: () => number = () => Date.now(),
): Promise<RunResult> {
  const outputs: unknown[] = [];
  const log: LogEntry[] = [];
  let cost = 0;
  let last: unknown = null;
  for (let i = 0; i < draft.steps.length; i++) {
    const step = draft.steps[i];
    const started = clock();
    if (step.kind === "rule") {
      const actual = readPath(outputs[step.step], step.path);
      const passed = checkRule(actual, step.op, step.value);
      log.push({
        index: i,
        kind: "rule",
        label: `step ${step.step + 1} · ${step.path} ${RULE_OPS[step.op]} ${step.value}`,
        status: passed ? "pass" : "skip",
        ms: clock() - started,
        detail: `Got ${typeof actual === "string" ? actual : JSON.stringify(actual ?? null)}`,
      });
      if (!passed) return { outcome: "stopped", log, output: { stopped: true, at: i + 1, reason: `Rule not met: ${step.path} ${RULE_OPS[step.op]} ${step.value}` }, cost };
      continue;
    }
    const args: Record<string, unknown> = {};
    for (const [field, b] of Object.entries(step.inputs)) {
      args[field] = b.from === "input" ? (input[b.field] ?? "") : b.from === "step" ? readPath(outputs[b.step], b.path) : parseFixed(b.value);
    }
    try {
      const out = await run(step.skill, args);
      outputs[i] = out;
      last = out;
      const price = skills[step.skill]?.price ?? 0;
      cost = Math.round((cost + price) * 1e6) / 1e6;
      log.push({ index: i, kind: "skill", label: step.skill, status: "ok", ms: clock() - started, input: args, output: out, price });
    } catch (e) {
      log.push({ index: i, kind: "skill", label: step.skill, status: "error", ms: clock() - started, input: args, detail: (e as Error).message });
      return { outcome: "failed", log, output: null, cost };
    }
  }
  return { outcome: "done", log, output: last, cost };
}

/** What the skills in a definition cost as paid calls, in USDG, if every step runs. */
export function stepCost(draft: Pick<StudioDraft, "steps">, skills: Record<string, SkillSpec>): number {
  return Math.round(draft.steps.reduce((n, s) => n + (s.kind === "skill" ? (skills[s.skill]?.price ?? 0) : 0), 0) * 1e6) / 1e6;
}

const jsPath = (path: string) => path.split(".").map((p) => (/^\d+$/.test(p) ? `?.[${p}]` : `?.[${JSON.stringify(p)}]`)).join("");

/** Seller code for a Studio agent: a paid endpoint that runs the same steps through @merxagent/sdk, paying each skill. */
export function exportCode(agent: StudioDraft, skills: Record<string, SkillSpec>, siteUrl: string): string {
  const maxStep = Math.max(...agent.steps.map((s) => (s.kind === "skill" ? (skills[s.skill]?.price ?? 0) : 0)));
  const inputType = `{ ${agent.inputs.map((f) => `${f}: string`).join("; ")} }`;
  const checks = agent.inputs.map((f) => `typeof (input as Record<string, unknown>)?.${f} === "string"`).join(" && ");
  const lines: string[] = [];
  agent.steps.forEach((s, i) => {
    if (s.kind === "skill") {
      const args = Object.entries(s.inputs)
        .map(([field, b]) => `${field}: ${b.from === "input" ? b.field : b.from === "step" ? `s${b.step}.output${jsPath(b.path)}` : JSON.stringify(parseFixed(b.value))}`)
        .join(", ");
      lines.push(`      const s${i} = await merx.call<any>(${JSON.stringify(s.skill)}, { ${args} }); // ${skills[s.skill]?.price ?? "?"} USDG`);
    } else {
      // The same checks as checkRule, so the exported agent behaves exactly as it did in Studio's test runs.
      const actual = `s${s.step}.output${jsPath(s.path)}`;
      const expected = JSON.stringify(s.value.trim().toLowerCase());
      const cond =
        s.op === "gt" || s.op === "lt"
          ? `Number.isFinite($ruleNumber(${actual})) && $ruleNumber(${actual}) ${s.op === "gt" ? ">" : "<"} ${Number(s.value)}`
          : s.op === "contains" || s.op === "not_contains"
            ? `${s.op === "not_contains" ? "!" : ""}$ruleText(${actual}).toLowerCase().includes(${expected})`
            : `$ruleText(${actual}).toLowerCase() ${s.op === "eq" ? "===" : "!=="} ${expected}`;
      lines.push(`      if (!(${cond})) return { stopped: true, at: ${i + 1}, reason: ${JSON.stringify(`Rule not met: ${s.path} ${RULE_OPS[s.op]} ${s.value}`)} };`);
    }
  });
  const lastSkill = agent.steps.map((s, i) => (s.kind === "skill" ? i : -1)).filter((i) => i >= 0).pop();
  const slug = agent.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
  return `// ${agent.name}, built in Merx Studio (${siteUrl}/studio).
// A self-funding agent: buyers pay ${agent.price} USDG per call into this agent's own wallet, and it pays each skill it
// uses out of that money and keeps the difference. It needs no top-ups and no ETH: once it is listed at ${siteUrl}/list,
// Merx settles its sales and refunds without gas. If a call fails after payment, the buyer is refunded from its wallet.
// Deploy it anywhere that runs Node with AGENT_KEY set to a new, empty wallet, then list it.
import { Merx } from "@merxagent/sdk";
import { HttpFacilitator, handlePaidRequest, MAINNET, usdgBalance } from "@merxagent/sdk/seller";
import { createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const agentKey = privateKeyToAccount(process.env.AGENT_KEY as \`0x\${string}\`); // the agent's own wallet; it can start empty
const client = createPublicClient({ chain: MAINNET.chain, transport: http(MAINNET.chain.rpcUrls.default.http[0]) });
const facilitator = new HttpFacilitator(${JSON.stringify(`${siteUrl}/api/facilitator`)});
const merx = new Merx({ signer: agentKey, baseUrl: ${JSON.stringify(siteUrl)}, policy: { maxPerCall: "${maxStep || 0.01}", maxPerDay: "5" } });
${
  agent.steps.some((s) => s.kind === "rule")
    ? `
// The rule checks Merx Studio ran when you tested this agent.
const $ruleText = (v: unknown): string => {
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v ?? null) ?? "null";
  } catch {
    return "";
  }
};
const $ruleNumber = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
`
    : ""
}
export async function POST(request: Request) {
  return handlePaidRequest(request, {
    price: "${agent.price}", // USDG per call
    payTo: agentKey.address,
    network: MAINNET,
    resource: { url: "https://your-agent.example/v1/${slug}" },
    facilitator,
    // Settle first so the agent can pay its skills from this payment; refund from its wallet if the call fails.
    selfFunding: { signer: agentKey, balance: usdgBalance(client, agentKey.address, MAINNET) },
    validate: (input) =>
      ${checks}
        ? { ok: true, value: input as ${inputType} }
        : { ok: false, error: ${JSON.stringify(`${agent.inputs.join(", ")} required`)} },
    handler: async ({ ${agent.inputs.join(", ")} }) => {
${lines.join("\n")}
      return s${lastSkill}.output;
    },
  });
}
`;
}
