// Stores Merx Arena's latest report and a short history of each skill's served accuracy, for the /arena page and API.

import { percent, type ArenaReport } from "./live/arena.ts";
import { readJson, updateDoc } from "./store.ts";

const LATEST = "arena/latest.json";
const HISTORY = "arena/history.json";
export const HISTORY_RUNS = 26;

export interface ArenaHistory {
  runs: { at: string; scores: Record<string, number> }[];
}

export const readArena = () => readJson<ArenaReport | null>(LATEST, null).catch(() => null);
export const readArenaHistory = () => readJson<ArenaHistory>(HISTORY, { runs: [] }).catch(() => ({ runs: [] }) as ArenaHistory);

export async function writeArena(report: ArenaReport) {
  await updateDoc<ArenaReport | null>(LATEST, null, () => report);
  await updateDoc<ArenaHistory>(HISTORY, { runs: [] }, (h) => ({
    runs: [...h.runs, { at: report.at, scores: Object.fromEntries(report.ranking.map((e) => [e.skill, percent(e.served.score)])) }].slice(-HISTORY_RUNS),
  }));
}
