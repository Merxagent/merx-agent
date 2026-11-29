// Free trial calls: a few small calls per visitor per day, so people can see a real result before they hold USDG.
// Counts live in memory per server instance. That keeps the trial free of storage and personal data; the
// trade-off is that a visitor routed to a fresh instance may get a few extra calls, never fewer.

export const TRIAL_CALLS_PER_DAY = 3;
export const TRIAL_MAX_TEXT = 500;
export const TRIAL_MAX_BLOCKS = 10;
const INSTANCE_DAILY_CAP = 500;

type Counter = { day: string; used: number };

export class TrialLimiter {
  private readonly perVisitor = new Map<string, Counter>();
  private total: Counter = { day: "", used: 0 };
  private readonly perDay: number;
  private readonly cap: number;
  private readonly now: () => number;

  constructor(perDay = TRIAL_CALLS_PER_DAY, cap = INSTANCE_DAILY_CAP, now: () => number = Date.now) {
    this.perDay = perDay;
    this.cap = cap;
    this.now = now;
  }

  private today() {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  remaining(visitor: string): number {
    const c = this.perVisitor.get(visitor);
    return c && c.day === this.today() ? Math.max(0, this.perDay - c.used) : this.perDay;
  }

  /** Takes one call for the visitor. Returns the calls left after this one, or null if none were left. */
  take(visitor: string): number | null {
    const day = this.today();
    if (this.total.day !== day) {
      this.total = { day, used: 0 };
      this.perVisitor.clear();
    }
    if (this.total.used >= this.cap) return null;
    const c = this.perVisitor.get(visitor) ?? { day, used: 0 };
    if (c.used >= this.perDay) return null;
    c.used += 1;
    this.perVisitor.set(visitor, c);
    this.total.used += 1;
    return this.perDay - c.used;
  }

  /** Gives a call back, used when the skill itself failed. */
  refund(visitor: string) {
    const c = this.perVisitor.get(visitor);
    if (c && c.day === this.today() && c.used > 0) {
      c.used -= 1;
      this.total.used = Math.max(0, this.total.used - 1);
    }
  }
}

/** Trial inputs must be small. Returns the input to run (chain snapshots default to the trial block limit) or an error message. */
export function prepareTrialInput(skillKey: string, input: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (typeof o.text === "string" && o.text.length > TRIAL_MAX_TEXT) return { ok: false, error: `Free calls take up to ${TRIAL_MAX_TEXT} characters of text.` };
  if (skillKey === "tally/chain-snapshot") {
    if (o.blocks === undefined) return { ok: true, value: { ...o, blocks: TRIAL_MAX_BLOCKS } };
    if (typeof o.blocks !== "number" || o.blocks > TRIAL_MAX_BLOCKS) return { ok: false, error: `Free calls sample up to ${TRIAL_MAX_BLOCKS} blocks.` };
  }
  return { ok: true, value: input };
}

/** A stable, non-reversible visitor key from the request's client IP. */
export async function visitorKey(request: Request): Promise<string> {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`merx-trial:${ip}`));
  return Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
