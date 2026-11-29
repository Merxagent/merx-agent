// Keeps the daily AI call counts in the document store, so a restart or redeploy does not reset the day's limits.

import { readJson, updateDoc } from "../store.ts";
import type { AiBudget, AiTier } from "./ai.ts";

const DOC = "ai/usage.json";
const SAVE_DELAY_MS = 2_000;

type Saved = Record<string, { day: string; used: Partial<Record<AiTier, number>> }>;

/** Loads saved counts into each budget, then saves them shortly after every change. */
export function persistUsage(budgets: Record<string, AiBudget>) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    timer = null;
    void updateDoc<Saved>(DOC, {}, () => Object.fromEntries(Object.entries(budgets).map(([name, b]) => [name, b.snapshot()]))).catch(() => {});
  };
  const schedule = () => {
    timer ??= setTimeout(save, SAVE_DELAY_MS);
    timer.unref?.();
  };
  for (const budget of Object.values(budgets)) budget.onChange = schedule;
  return readJson<Saved>(DOC, {})
    .then((saved) => {
      for (const [name, budget] of Object.entries(budgets)) budget.restore(saved[name]);
    })
    .catch(() => {});
}
