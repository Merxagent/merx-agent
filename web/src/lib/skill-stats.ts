// Public trust signals per skill: 30-day paid usage from the verified sales ledger, recorded uptime and buyer ratings.
// Server-only; pages pass the result to client components as plain data.

import { listedSkills } from "./data.ts";
import { loadHealth, uptimePercent } from "./health.ts";
import { liveStatus } from "./live/runtime.ts";
import { skillRating } from "./ratings.ts";
import { usageFor } from "./sales.ts";

export interface SkillStats {
  buyers: number;
  calls: number;
  lastCallAt: string | null;
  /** Seconds between the last paid call and when these stats were loaded. */
  lastCallAgo: number | null;
  uptime: number | null;
  rating: { average: number; count: number } | null;
}

export type StatsByKey = Record<string, SkillStats>;

export async function loadSkillStats(now = Date.now()): Promise<StatsByKey> {
  const [usage, health, ratings] = await Promise.all([
    usageFor(liveStatus().payTo, 30, now).catch(() => ({}) as Awaited<ReturnType<typeof usageFor>>),
    loadHealth().catch(() => null),
    Promise.all(listedSkills.map((s) => skillRating(s.key).catch(() => null))),
  ]);
  return Object.fromEntries(
    listedSkills.map((s, i) => {
      const u = usage[s.key];
      return [
        s.key,
        {
          buyers: u?.buyers ?? 0,
          calls: u?.calls ?? 0,
          lastCallAt: u?.last ? new Date(u.last).toISOString() : null,
          lastCallAgo: u?.last ? Math.max(0, Math.round((now - u.last) / 1000)) : null,
          uptime: health ? uptimePercent(health, s.key) : null,
          rating: ratings[i],
        },
      ];
    }),
  );
}
