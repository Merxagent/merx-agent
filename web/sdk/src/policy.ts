import { parseUnits } from "viem";

export interface SpendingPolicy {
  /** Largest single payment allowed, in token units (e.g. "0.50"). */
  maxPerCall?: string;
  /** Total allowed per UTC day, in token units (e.g. "25"). */
  maxPerDay?: string;
  /** If set, only these agent ids may be paid. */
  allowAgents?: string[];
  /** After this moment, no payment is signed. Date, ISO string or epoch milliseconds. */
  expiresAt?: Date | string | number;
}

export interface PolicyCheck {
  amount: bigint;
  agentId?: string;
}

/** A budget hold. Commit it once the payment settles, release it otherwise. */
export interface Reservation {
  commit(): void;
  release(): void;
}

export type ReserveResult = { ok: true; reservation: Reservation } | { ok: false; reason: string };

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Enforces a spending policy before anything is signed. Spending is tracked per UTC day,
 * and in-flight payments are reserved so concurrent calls cannot exceed the daily cap.
 */
export class PolicyGuard {
  private readonly policy: SpendingPolicy;
  private readonly now: () => number;
  private readonly maxPerCall: bigint | null;
  private readonly maxPerDay: bigint | null;
  private readonly expiresAtMs: number | null;
  private spent = BigInt(0);
  private reserved = BigInt(0);
  private day: string;

  constructor(policy: SpendingPolicy = {}, decimals = 6, now: () => number = () => Date.now()) {
    this.policy = policy;
    this.now = now;
    this.maxPerCall = policy.maxPerCall !== undefined ? parseUnits(policy.maxPerCall, decimals) : null;
    this.maxPerDay = policy.maxPerDay !== undefined ? parseUnits(policy.maxPerDay, decimals) : null;
    if (policy.expiresAt !== undefined) {
      const ms = new Date(policy.expiresAt).getTime();
      if (Number.isNaN(ms)) throw new Error(`Invalid expiresAt: ${String(policy.expiresAt)}`);
      this.expiresAtMs = ms;
    } else {
      this.expiresAtMs = null;
    }
    this.day = dayKey(this.now());
  }

  private roll() {
    const today = dayKey(this.now());
    if (today !== this.day) {
      this.day = today;
      this.spent = BigInt(0);
    }
  }

  /** The daily cap in base units, or null when there is none. */
  get dailyCap(): bigint | null {
    return this.maxPerDay;
  }

  spentToday(): bigint {
    this.roll();
    return this.spent;
  }

  private evaluate({ amount, agentId }: PolicyCheck): string | null {
    if (amount <= BigInt(0)) return "Amount must be greater than zero";
    if (this.expiresAtMs !== null && this.now() >= this.expiresAtMs) return "Spending policy has expired";
    if (this.policy.allowAgents && (!agentId || !this.policy.allowAgents.includes(agentId))) {
      return `Agent ${agentId ?? "(unknown)"} is not on the allowlist`;
    }
    if (this.maxPerCall !== null && amount > this.maxPerCall) return "Price exceeds the per-call cap";
    if (this.maxPerDay !== null && this.spent + this.reserved + amount > this.maxPerDay) return "Daily cap would be exceeded";
    return null;
  }

  check(input: PolicyCheck): { ok: true } | { ok: false; reason: string } {
    this.roll();
    const reason = this.evaluate(input);
    return reason ? { ok: false, reason } : { ok: true };
  }

  reserve(input: PolicyCheck): ReserveResult {
    this.roll();
    const reason = this.evaluate(input);
    if (reason) return { ok: false, reason };
    const amount = input.amount;
    this.reserved += amount;
    let open = true;
    return {
      ok: true,
      reservation: {
        // A payment counts toward the day it settles in.
        commit: () => {
          if (!open) return;
          open = false;
          this.reserved -= amount;
          this.roll();
          this.spent += amount;
        },
        release: () => {
          if (!open) return;
          open = false;
          this.reserved -= amount;
        },
      },
    };
  }
}
