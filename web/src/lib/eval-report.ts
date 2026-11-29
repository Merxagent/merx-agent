import type { EvalReport } from "./live/eval.ts";
import { readJson, updateDoc } from "./store.ts";

const DOC = "eval/latest.json";

export const readEvalReport = () => readJson<EvalReport | null>(DOC, null).catch(() => null);

export const writeEvalReport = (report: EvalReport) => updateDoc<EvalReport | null>(DOC, null, () => report);
