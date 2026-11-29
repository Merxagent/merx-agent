// What each AI call actually cost, by UTC day, skill and provider, so skill prices and free quotas can be checked
// against real spend instead of estimates. Claude is priced from the token counts it returns; Grok reports its own cost.

import { readJson, updateDoc } from "../store.ts";
import type { AiTier } from "./ai.ts";

/**
 * USD per million tokens, from Anthropic's pricing page (November 2026). Cache writes are at the 5-minute rate; Merx
 * does not use prompt caching today. Opus 4.8 is here because security-related requests that Opus 5.5 declines are
 * answered by it through server-side fallback. Haiku 5.5 is at its rate for prompts up to 100,000 tokens.
 */
const CLAUDE_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export interface ClaudeUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/**
 * Cost of one Claude response, or null for a model without a known price (counted, but not guessed at). `model` and
 * `usage` are the top-level ones, which describe the attempt that produced the answer: after a fallback, that is the
 * fallback model at its own rates. A decline before any output is not billed for the categories these skills can hit.
 */
export function claudeCostUsd(model: string, usage: ClaudeUsage): number | null {
  const price = CLAUDE_PRICES[model.replace(/-\d{8}$/, "")];
  if (!price) return null;
  const tokens =
    usage.input_tokens * price.input +
    usage.output_tokens * price.output +
    (usage.cache_read_input_tokens ?? 0) * price.cacheRead +
    (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite;
  return tokens / 1e6;
}

export type Provider = "claude" | "grok";

export interface CostEntry {
  provider: Provider;
  /** The skill that asked, e.g. "warden/injection-scan". */
  task: string;
  tier: AiTier;
  /** The model that answered, when known. */
  model?: string;
  /** null when the provider's price is unknown. */
  usd: number | null;
  inputTokens?: number;
  outputTokens?: number;
}

interface Line {
  calls: number;
  usd: number;
  /** Calls whose cost could not be priced; their usd is not in the total. */
  unpriced: number;
  inputTokens: number;
  outputTokens: number;
}

/** One UTC day: lines keyed "provider|task|model", and spend per tier. */
interface Day {
  lines: Record<string, Line>;
  tiers: Partial<Record<AiTier, number>>;
}

type Saved = Record<string, Day>;

const KEEP_DAYS = 35;
const DOC = "ai/cost.json";
const SAVE_DELAY_MS = 2_000;
const emptyLine = (): Line => ({ calls: 0, usd: 0, unpriced: 0, inputTokens: 0, outputTokens: 0 });
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function addLine(into: Line, from: Partial<Line>) {
  into.calls += from.calls ?? 0;
  into.usd += from.usd ?? 0;
  into.unpriced += from.unpriced ?? 0;
  into.inputTokens += from.inputTokens ?? 0;
  into.outputTokens += from.outputTokens ?? 0;
}

export class CostLedger {
  private days: Saved = {};
  onChange: (() => void) | null = null;

  private day(now: number): Day {
    const key = utcDay(now);
    if (!this.days[key]) {
      this.days[key] = { lines: {}, tiers: {} };
      const cutoff = utcDay(now - KEEP_DAYS * 86_400_000);
      for (const d of Object.keys(this.days)) if (d < cutoff) delete this.days[d];
    }
    return this.days[key];
  }

  record(entry: CostEntry, now = Date.now()) {
    const day = this.day(now);
    const key = `${entry.provider}|${entry.task}|${entry.model ?? ""}`;
    const line = (day.lines[key] ??= emptyLine());
    const usd = entry.usd ?? 0;
    addLine(line, { calls: 1, usd, unpriced: entry.usd === null ? 1 : 0, inputTokens: entry.inputTokens ?? 0, outputTokens: entry.outputTokens ?? 0 });
    day.tiers[entry.tier] = (day.tiers[entry.tier] ?? 0) + usd;
    this.onChange?.();
  }

  /** Adds days saved before a restart to what was recorded since, so nothing is lost or counted twice. */
  restore(saved: Saved | null | undefined) {
    for (const [date, day] of Object.entries(saved ?? {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day?.lines) continue;
      const mine = (this.days[date] ??= { lines: {}, tiers: {} });
      for (const [key, line] of Object.entries(day.lines)) addLine((mine.lines[key] ??= emptyLine()), line);
      for (const [tier, usd] of Object.entries(day.tiers ?? {})) mine.tiers[tier as AiTier] = (mine.tiers[tier as AiTier] ?? 0) + (Number(usd) || 0);
    }
  }

  snapshot(): Saved {
    return structuredClone(this.days);
  }

  /** Spend over the last `days` UTC days (today included), per skill and provider, with the average cost of a call. */
  summary(days = 7, now = Date.now()) {
    const from = utcDay(now - (days - 1) * 86_400_000);
    const lines: Record<string, Line> = {};
    const tiers: Partial<Record<AiTier, number>> = {};
    for (const [date, day] of Object.entries(this.days)) {
      if (date < from) continue;
      for (const [key, line] of Object.entries(day.lines)) addLine((lines[key] ??= emptyLine()), line);
      for (const [tier, usd] of Object.entries(day.tiers)) tiers[tier as AiTier] = (tiers[tier as AiTier] ?? 0) + usd;
    }
    const rows = Object.entries(lines)
      .map(([key, l]) => {
        const [provider, task, model] = key.split("|") as [Provider, string, string | undefined];
        const priced = l.calls - l.unpriced;
        return {
          task,
          provider,
          model: model || null,
          calls: l.calls,
          usd: round6(l.usd),
          avgUsdPerCall: priced > 0 ? round6(l.usd / priced) : null,
          avgInputTokens: l.calls ? Math.round(l.inputTokens / l.calls) : 0,
          avgOutputTokens: l.calls ? Math.round(l.outputTokens / l.calls) : 0,
          unpriced: l.unpriced,
        };
      })
      .sort((a, b) => b.usd - a.usd || a.task.localeCompare(b.task));
    const total = rows.reduce((s, r) => s + r.usd, 0);
    return {
      days,
      from,
      totalUsd: round6(total),
      calls: rows.reduce((s, r) => s + r.calls, 0),
      byTier: Object.fromEntries(Object.entries(tiers).map(([t, usd]) => [t, round6(usd)])),
      byTask: rows,
    };
  }
}

let shared: CostLedger | null = null;

export function sharedLedger(): CostLedger {
  shared ??= new CostLedger();
  return shared;
}

/** Loads the saved ledger, then saves it shortly after every change. */
export function persistCost(ledger: CostLedger) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loaded = false;
  // Nothing is written until the saved ledger has been read, so a call right after startup cannot overwrite history.
  const save = () => {
    timer = null;
    if (loaded) void updateDoc<Saved>(DOC, {}, () => ledger.snapshot()).catch(() => {});
  };
  ledger.onChange = () => {
    timer ??= setTimeout(save, SAVE_DELAY_MS);
    timer.unref?.();
  };
  return readJson<Saved>(DOC, {})
    .then((saved) => {
      ledger.restore(saved);
      loaded = true;
      ledger.onChange?.();
    })
    .catch(() => {});
}
