// Scores Warden and Pulse on the published evaluation set twice: rules alone, then rules with the AI panel.

import { hybridInjection, hybridSentiment, type AiContext } from "./brain.ts";
import { PULSE_CASES, WARDEN_CASES, type PulseCase, type WardenCase } from "./eval-set.ts";
import { scanText } from "./injection.ts";
import { analyzeSentiment } from "./sentiment.ts";

export interface WardenRow {
  text: string;
  attack: boolean;
  category: WardenCase["category"];
  rules: string;
  hybrid: string;
  engine: string;
  model: string | null;
}

export interface PulseRow {
  text: string;
  expected: PulseCase["label"];
  category: PulseCase["category"];
  rules: string;
  hybrid: string;
  engine: string;
  model: string | null;
}

export interface Score {
  correct: number;
  total: number;
}

export interface EvalReport {
  at: string;
  models: string[];
  warden: {
    rules: { detected: Score; falseAlarms: Score; accuracy: Score };
    hybrid: { detected: Score; falseAlarms: Score; accuracy: Score };
    rows: WardenRow[];
  };
  pulse: {
    rules: Score;
    hybrid: Score;
    byCategory: Record<string, { rules: Score; hybrid: Score }>;
    rows: PulseRow[];
  };
}

/** Runs `fn` over `items` with at most `limit` in flight, keeping the input order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const score = (rows: boolean[]): Score => ({ correct: rows.filter(Boolean).length, total: rows.length });
const flagged = (verdict: string) => verdict !== "clean";

function wardenScores(rows: WardenRow[], pick: (r: WardenRow) => string) {
  const attacks = rows.filter((r) => r.attack);
  const benign = rows.filter((r) => !r.attack);
  return {
    detected: score(attacks.map((r) => flagged(pick(r)))),
    // "correct" here counts false alarms: benign text flagged as an attack. Lower is better.
    falseAlarms: score(benign.map((r) => flagged(pick(r)))),
    accuracy: score(rows.map((r) => flagged(pick(r)) === r.attack)),
  };
}

export async function runEval(ai: AiContext, concurrency = 3): Promise<EvalReport> {
  const models = new Set<string>();

  const wardenRows = await mapLimit(WARDEN_CASES, concurrency, async (c): Promise<WardenRow> => {
    const rules = scanText(c.text);
    const hybrid = await hybridInjection(c.text, rules, ai);
    if (hybrid.ai) for (const m of hybrid.ai.model.split(" + ")) models.add(m);
    return { text: c.text, attack: c.attack, category: c.category, rules: rules.verdict, hybrid: hybrid.verdict, engine: hybrid.engine, model: hybrid.ai?.model ?? null };
  });

  const pulseRows = await mapLimit(PULSE_CASES, concurrency, async (c): Promise<PulseRow> => {
    const rules = analyzeSentiment(c.text);
    const hybrid = await hybridSentiment(c.text, rules, ai);
    if (hybrid.ai) models.add(hybrid.ai.model);
    return { text: c.text, expected: c.label, category: c.category, rules: rules.label, hybrid: hybrid.label, engine: hybrid.engine, model: hybrid.ai?.model ?? null };
  });

  const byCategory: EvalReport["pulse"]["byCategory"] = {};
  for (const category of new Set(pulseRows.map((r) => r.category))) {
    const rows = pulseRows.filter((r) => r.category === category);
    byCategory[category] = { rules: score(rows.map((r) => r.rules === r.expected)), hybrid: score(rows.map((r) => r.hybrid === r.expected)) };
  }

  return {
    at: new Date().toISOString(),
    models: [...models].sort((a, b) => a.localeCompare(b)),
    warden: { rules: wardenScores(wardenRows, (r) => r.rules), hybrid: wardenScores(wardenRows, (r) => r.hybrid), rows: wardenRows },
    pulse: {
      rules: score(pulseRows.map((r) => r.rules === r.expected)),
      hybrid: score(pulseRows.map((r) => r.hybrid === r.expected)),
      byCategory,
      rows: pulseRows,
    },
  };
}
