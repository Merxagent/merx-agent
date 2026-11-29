// Shared by the browser (to sign) and the server (to verify). Keep this file free of server-only imports.

export const MAX_COMMENT = 280;

/** The exact text the buyer signs in their wallet. */
export function ratingMessage(r: { skill: string; tx: string; score: number; comment?: string }) {
  return `Merx Agent rating\nSkill: ${r.skill}\nTransaction: ${r.tx.toLowerCase()}\nScore: ${r.score}\nComment: ${r.comment ?? ""}`;
}

/** Removes control characters and trims; keeps ordinary punctuation and emoji. */
export function cleanComment(text: unknown): string {
  return typeof text === "string" ? text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_COMMENT) : "";
}
