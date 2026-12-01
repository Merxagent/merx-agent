import { getAddress, type Account, type Chain, type Transport, type WalletClient } from "viem";
import { createPaymentPayload, type TypedDataSigner } from "./eip3009.ts";
import { decodeHeader, encodeHeader, tryDecodeHeader } from "./encoding.ts";
import { networkByKey, type Network } from "./networks.ts";
import { PolicyGuard, type SpendingPolicy } from "./policy.ts";
import type { Address, PaymentRequired, PaymentRequirements, SettleResponse } from "./types.ts";
import { HEADER_PAYMENT_REQUIRED, HEADER_PAYMENT_RESPONSE, HEADER_PAYMENT_SIGNATURE, HEADER_PRIVATE, X402_VERSION } from "./types.ts";
import { trimTrailingSlashes } from "./url.ts";
import { createPermit2Payload, isPermit2Requirement, type Permit2Signer } from "./permit2.ts";

export const DEFAULT_BASE_URL = "https://merxagent.com";

export interface CatalogSkill {
  id: string;
  name: string;
  summary: string;
  category: string;
  agent: string;
  live: boolean;
  price: { amount: string; token: string; unit: string };
  endpoint: string;
  network: string;
  input: Record<string, string>;
  output: Record<string, string>;
  /** "merx" for Merx's own skills, "independent" for sellers who list their own endpoint. */
  operator?: "merx" | "independent";
  /** The seller's wallet, the address its reputation is read for. */
  payTo?: string;
  /** Paid use over the last 30 days, from settled payments and recorded checks. */
  last30d?: { buyers: number; paidCalls: number; lastPaidCallAt: string | null; uptimePercent: number | null };
  /** Set by find() with rankBy "accuracy": the skill's latest Merx Arena result, or null when it is not benchmarked. */
  arena?: SkillAccuracy | null;
  /** Set by find() with rankBy "reputation": the seller's score out of 100, or null when it could not be read. */
  sellerScore?: number | null;
}

/** One skill's measured accuracy in the latest Merx Arena run. */
export interface SkillAccuracy {
  /** Share of cases answered correctly, 0 to 1, in the mode a buyer gets by default. */
  accuracy: number;
  correct: number;
  cases: number;
  /** When the run finished (ISO). */
  at: string;
}

/** What /api/v1/arena returns: every benchmarked skill, scored on public cases. See merxagent.com/arena. */
export interface ArenaReport {
  at: string;
  models: string[];
  ranking: {
    skill: string;
    name: string;
    task: string;
    cases: number;
    served: { mode: string; score: { correct: number; total: number } };
    other?: { mode: string; score: { correct: number; total: number } };
    notes: string[];
  }[];
}

export class MerxError extends Error {
  readonly code: string;
  readonly status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "MerxError";
    this.code = code;
    this.status = status;
  }
}

/** Adapts a viem WalletClient (browser wallet or local account) into a payment signer. */
export function walletClientSigner(wallet: WalletClient<Transport, Chain | undefined, Account>): TypedDataSigner {
  return {
    address: wallet.account.address,
    signTypedData: (args) => wallet.signTypedData({ account: wallet.account, ...args }),
  };
}

/** Emitted after every settled payment. Amounts are in USDG base units (6 decimals). */
export interface PaymentEvent {
  url: string;
  agentId?: string;
  amount: bigint;
  transaction: string;
  spentToday: bigint;
  dailyCap: bigint | null;
}

/** Emitted once per UTC day, when spending first reaches `alertAt` of the daily cap. */
export interface BudgetAlert {
  spentToday: bigint;
  dailyCap: bigint;
  share: number;
}

export interface MerxOptions {
  /** Signs payments. Without one, only free discovery works. */
  signer?: TypedDataSigner;
  policy?: SpendingPolicy;
  network?: Network["key"];
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Called after every settled payment, e.g. to log spend or post it to a webhook. */
  onPayment?: (event: PaymentEvent) => void;
  /** Share of the daily cap (0 to 1) at which `onBudgetAlert` fires. Default 0.8. */
  alertAt?: number;
  /** Called once per UTC day when spending reaches `alertAt` of `policy.maxPerDay`. */
  onBudgetAlert?: (alert: BudgetAlert) => void;
  /**
   * Ask Merx skills to run in private mode on every call: no AI model and no third-party lookups see the input, and the
   * call is left off Merx's public records. Can also be set per call. Sellers outside Merx ignore it.
   */
  privateMode?: boolean;
}

export interface CallResult<T> {
  output: T;
  /** The settlement receipt, with the transaction hash on chain 4663. Null when the call was free. */
  receipt: SettleResponse | null;
  /**
   * What this call cost, in USDG base units (6 decimals) as a string: "2000" is 0.002 USDG. Use `formatUnits(paid, 6)`
   * from viem to show it. Null when nothing was paid.
   */
  paid: string | null;
}

/** Pay in a token other than USDG, through Permit2. `maxAmount` is in the token's base units (for MERX, 18 decimals). */
export interface PayWith {
  token: Address;
  maxAmount: string;
}

/** What /api/v1/reputation returns for a seller. See merxagent.com/methodology#reputation. */
export interface SellerReputation {
  address: Address;
  network: string;
  version: number;
  score: number;
  max: 100;
  asOf: string;
  kind: "merx" | "independent" | "unknown";
  components: { key: "income" | "buyers" | "uptime" | "ratings" | "loans"; label: string; points: number; max: number; value: string; measured: boolean }[];
  flags: string[];
  methodology: string;
  sources: { income: string; loans: string | null };
}

export interface FindOptions {
  liveOnly?: boolean;
  maxPrice?: string;
  category?: string;
  /**
   * How to order the matches. "relevance" (default): most query words matched, then cheapest. "accuracy": skills
   * benchmarked in Merx Arena first, most accurate first, then the rest by relevance. "reputation": sellers with the
   * highest reputation score first; a seller whose score could not be read comes last. Ties fall back to relevance.
   */
  rankBy?: "relevance" | "accuracy" | "reputation";
}

/** Reputation scores are read at most this often per seller. */
const REPUTATION_TTL_MS = 5 * 60_000;

/** Missing declared output fields mean the seller broke its contract; never pass that on silently. */
export function missingOutputFields(output: unknown, schema: Record<string, string>): string[] {
  if (!output || typeof output !== "object" || Array.isArray(output)) return Object.keys(schema);
  return Object.keys(schema).filter((k) => !schema[k].includes("optional") && !(k in (output as Record<string, unknown>)));
}

export class Merx {
  readonly network: Network;
  readonly policy: PolicyGuard;
  private readonly signer?: TypedDataSigner;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private catalogCache: Promise<CatalogSkill[]> | null = null;
  private readonly onPayment?: (event: PaymentEvent) => void;
  private readonly onBudgetAlert?: (alert: BudgetAlert) => void;
  private readonly alertAt: number;
  private readonly privateMode: boolean;
  private alertedDay: string | null = null;

  constructor(options: MerxOptions = {}) {
    this.network = networkByKey(options.network ?? "robinhood");
    this.signer = options.signer;
    this.policy = new PolicyGuard(options.policy, this.network.usdg.decimals);
    this.baseUrl = trimTrailingSlashes(options.baseUrl ?? DEFAULT_BASE_URL);
    this.fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
    this.onPayment = options.onPayment;
    this.onBudgetAlert = options.onBudgetAlert;
    const alertAt = options.alertAt ?? 0.8;
    if (!(alertAt > 0 && alertAt <= 1)) throw new Error("alertAt must be between 0 and 1");
    this.alertAt = alertAt;
    this.privateMode = options.privateMode ?? false;
  }

  /** Fires the payment event and, at most once per UTC day, the budget alert. Listener errors never break a call. */
  private notifySpend(url: string, agentId: string | undefined, amount: bigint, transaction: string) {
    const spentToday = this.policy.spentToday();
    const dailyCap = this.policy.dailyCap;
    try {
      this.onPayment?.({ url, agentId, amount, transaction, spentToday, dailyCap });
    } catch {
      // A broken listener must not turn a paid, delivered call into an error.
    }
    if (!this.onBudgetAlert || dailyCap === null || dailyCap <= BigInt(0)) return;
    const day = new Date().toISOString().slice(0, 10);
    const share = Number(spentToday) / Number(dailyCap);
    if (share >= this.alertAt && this.alertedDay !== day) {
      this.alertedDay = day;
      try {
        this.onBudgetAlert({ spentToday, dailyCap, share });
      } catch {
        // Same as above.
      }
    }
  }

  async catalog(refresh = false): Promise<CatalogSkill[]> {
    if (!this.catalogCache || refresh) {
      this.catalogCache = (async () => {
        const res = await this.fetchImpl(`${this.baseUrl}/api/v1/skills`);
        if (!res.ok) throw new MerxError("catalog_unavailable", `Catalog request failed (HTTP ${res.status})`, res.status);
        const body = (await res.json()) as { skills: CatalogSkill[] };
        return body.skills;
      })();
      this.catalogCache.catch(() => (this.catalogCache = null));
    }
    return this.catalogCache;
  }

  /**
   * Finds skills by capability. By default results are ranked by relevance, then by price (cheapest first);
   * `rankBy` can put the most accurate skills or the most reputable sellers first instead (see FindOptions).
   */
  async find(query: string, options: FindOptions = {}): Promise<CatalogSkill[]> {
    const { liveOnly = true, maxPrice, category, rankBy = "relevance" } = options;
    if (rankBy !== "relevance" && rankBy !== "accuracy" && rankBy !== "reputation") throw new MerxError("invalid_rank", `rankBy must be relevance, accuracy or reputation, not ${String(rankBy)}`);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const max = maxPrice !== undefined ? Number(maxPrice) : Infinity;
    const matches = (await this.catalog())
      .filter((s) => (!liveOnly || s.live) && (!category || s.category === category))
      .filter((s) => Number(s.price.amount) <= max)
      .map((s) => {
        const hay = `${s.id} ${s.name} ${s.summary} ${s.category}`.toLowerCase();
        return { s, relevance: terms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0), rank: -1 };
      })
      .filter((x) => terms.length === 0 || x.relevance > 0);

    let annotate: (s: CatalogSkill) => CatalogSkill = (s) => s;
    if (rankBy === "accuracy" && matches.length) {
      const scores = accuracyBySkill(await this.arena());
      for (const m of matches) m.rank = scores.get(m.s.id)?.accuracy ?? -1;
      annotate = (s) => ({ ...s, arena: scores.get(s.id) ?? null });
    } else if (rankBy === "reputation" && matches.length) {
      const scores = await this.sellerScores(matches.map((m) => m.s.payTo));
      const scoreOf = (s: CatalogSkill) => (s.payTo ? scores.get(s.payTo.toLowerCase()) : undefined);
      for (const m of matches) m.rank = scoreOf(m.s) ?? -1;
      annotate = (s) => ({ ...s, sellerScore: scoreOf(s) ?? null });
    }
    matches.sort((a, b) => b.rank - a.rank || b.relevance - a.relevance || Number(a.s.price.amount) - Number(b.s.price.amount));
    return matches.map((m) => annotate(m.s));
  }

  /** The latest Merx Arena run: every benchmarked skill with its measured accuracy on public cases. Free. */
  async arena(): Promise<ArenaReport> {
    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/arena`);
    if (!res.ok) throw new MerxError("arena_unavailable", `Arena request failed (HTTP ${res.status})`, res.status);
    const body = (await res.json().catch(() => null)) as ArenaReport | null;
    if (!body || typeof body.at !== "string" || !Array.isArray(body.ranking)) throw new MerxError("arena_unavailable", "Arena response was malformed", res.status);
    return body;
  }

  private reputationCache = new Map<string, { at: number; score: Promise<number | null> }>();

  /**
   * Scores for each distinct seller, read at most every few minutes and six at a time. A seller whose score cannot be
   * read gets none; if no seller's score can be read at all, that is an error rather than a silent ordering by nothing.
   */
  private async sellerScores(addresses: (string | undefined)[]): Promise<Map<string, number>> {
    const distinct = [...new Set(addresses.filter((a): a is string => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a)).map((a) => a.toLowerCase()))];
    const now = Date.now();
    const lookup = (address: string) => {
      const hit = this.reputationCache.get(address);
      if (hit && now - hit.at < REPUTATION_TTL_MS) return hit.score;
      const score = this.reputation(address).then((r) => r.score, () => null);
      this.reputationCache.set(address, { at: now, score });
      // A failed read is not remembered, so the next search tries that seller again.
      score.then((s) => {
        if (s === null && this.reputationCache.get(address)?.score === score) this.reputationCache.delete(address);
      });
      return score;
    };
    const scores = new Map<string, number>();
    for (let i = 0; i < distinct.length; i += 6) {
      const batch = distinct.slice(i, i + 6);
      const read = await Promise.all(batch.map(lookup));
      batch.forEach((a, j) => read[j] !== null && scores.set(a, read[j] as number));
    }
    if (distinct.length > 0 && scores.size === 0) throw new MerxError("reputation_unavailable", "No seller's reputation could be read");
    return scores;
  }

  /** Calls a catalog skill by id ("agent/skill"), paying for it if the seller asks. */
  async call<T = unknown>(skillId: string, input: unknown, options: { validateOutput?: boolean; private?: boolean; payWith?: PayWith } = {}): Promise<CallResult<T>> {
    const skill = (await this.catalog()).find((s) => s.id === skillId);
    if (!skill) throw new MerxError("unknown_skill", `No skill with id ${skillId}`);
    if (!skill.live) throw new MerxError("not_live", `${skillId} is not accepting calls right now`);
    const result = await this.fetchWithPayment<T>(skill.endpoint, input, { agentId: skill.agent, private: options.private, payWith: options.payWith });
    if (options.validateOutput !== false) {
      const missing = missingOutputFields(result.output, skill.output);
      if (missing.length) throw new MerxError("schema_violation", `Seller response is missing: ${missing.join(", ")}`);
    }
    return result;
  }

  /**
   * A seller's reputation score (0–100) from checkable facts: income, distinct buyers, uptime, verified ratings and
   * loan record, with every component and where it came from. Free; nothing is paid.
   */
  async reputation(address: string): Promise<SellerReputation> {
    let checked: Address;
    try {
      checked = getAddress(address);
    } catch {
      throw new MerxError("invalid_address", `Not a wallet address: ${address}`);
    }
    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/reputation?address=${checked}`);
    if (!res.ok) throw new MerxError("reputation_unavailable", `Reputation request failed (HTTP ${res.status})`, res.status);
    const body = (await res.json().catch(() => null)) as SellerReputation | null;
    if (!body || typeof body.score !== "number" || !Array.isArray(body.components) || body.address?.toLowerCase() !== checked.toLowerCase()) {
      throw new MerxError("reputation_unavailable", "Reputation response was malformed", res.status);
    }
    return body;
  }

  /** POSTs JSON to any x402 endpoint on this network and pays in USDG within the spending policy. */
  async fetchWithPayment<T = unknown>(url: string, input: unknown, context: { agentId?: string; private?: boolean; payWith?: PayWith } = {}): Promise<CallResult<T>> {
    const privacy: Record<string, string> = (context.private ?? this.privateMode) ? { [HEADER_PRIVATE]: "1" } : {};
    const send = (headers: Record<string, string> = {}) =>
      this.fetchImpl(url, { method: "POST", headers: { "content-type": "application/json", ...privacy, ...headers }, body: JSON.stringify(input ?? {}) });

    const first = await send();
    if (first.status !== 402) return { output: await this.readOutput<T>(first), receipt: null, paid: null };

    const required = tryDecodeHeader<PaymentRequired>(first.headers.get(HEADER_PAYMENT_REQUIRED)) ?? ((await first.json().catch(() => null)) as PaymentRequired | null);
    if (!required || required.x402Version !== X402_VERSION || !Array.isArray(required.accepts)) {
      throw new MerxError("invalid_payment_required", "Seller sent a malformed 402 response", 402);
    }
    if (context.payWith) return this.payWithPermit2<T>(required, context.payWith, send);
    const option = this.pickRequirement(required.accepts);
    if (!option) throw new MerxError("no_supported_payment", `Seller does not accept USDG on ${this.network.caip2}`, 402);
    if (!this.signer) throw new MerxError("no_signer", "A signer is required to pay for this call", 402);

    const amount = BigInt(option.amount);
    const hold = this.policy.reserve({ amount, agentId: context.agentId });
    if (!hold.ok) throw new MerxError("policy_blocked", hold.reason, 402);

    // Budget accounting errs on the safe side: once a signed payment has left this process,
    // it counts as spent unless the seller explicitly reports that nothing was settled.
    let sent = false;
    try {
      const payload = await createPaymentPayload(this.signer, option, { resource: required.resource });
      sent = true;
      const second = await send({ [HEADER_PAYMENT_SIGNATURE]: encodeHeader(payload) });
      const receipt = tryDecodeHeader<SettleResponse>(second.headers.get(HEADER_PAYMENT_RESPONSE));
      if (second.status === 402 && !receipt?.success) {
        hold.reservation.release();
        const reason = receipt?.errorReason ?? tryDecodeHeader<PaymentRequired>(second.headers.get(HEADER_PAYMENT_REQUIRED))?.error ?? "payment_failed";
        throw new MerxError(reason, `Payment was not accepted: ${reason}`, 402);
      }
      hold.reservation.commit();
      const output = await this.readOutput<T>(second);
      if (receipt?.success) this.notifySpend(url, context.agentId, amount, receipt.transaction);
      return { output, receipt, paid: receipt?.success ? option.amount : null };
    } catch (error) {
      if (sent) hold.reservation.commit();
      else hold.reservation.release();
      throw error;
    }
  }

/**
   * Pays in another token through Permit2. The USDG spending policy does not cover other tokens, so `maxAmount` caps
   * this call in the token's base units: a seller asking for more is refused before anything is signed.
   */
  private async payWithPermit2<T>(required: PaymentRequired, payWith: PayWith, send: (headers?: Record<string, string>) => Promise<Response>): Promise<CallResult<T>> {
    const token = payWith.token.toLowerCase();
    const option = required.accepts.find((a) => a.scheme === "exact" && a.network === this.network.caip2 && isPermit2Requirement(a) && typeof a.asset === "string" && a.asset.toLowerCase() === token && /^\d+$/.test(a.amount));
    if (!option) throw new MerxError("no_supported_payment", `Seller does not accept ${payWith.token} through Permit2`, 402);
    if (!/^\d+$/.test(payWith.maxAmount) || BigInt(option.amount) > BigInt(payWith.maxAmount)) {
      throw new MerxError("policy_blocked", `Seller asks ${option.amount} base units, above the ${payWith.maxAmount} allowed for this call`, 402);
    }
    if (!this.signer) throw new MerxError("no_signer", "A signer is required to pay for this call", 402);
    // viem accounts and wallet clients sign any typed data; the narrower TypedDataSigner type only describes USDG's.
    const payload = await createPermit2Payload(this.signer as unknown as Permit2Signer, option, { resource: required.resource });
    const second = await send({ [HEADER_PAYMENT_SIGNATURE]: encodeHeader(payload) });
    const receipt = tryDecodeHeader<SettleResponse>(second.headers.get(HEADER_PAYMENT_RESPONSE));
    if (second.status === 402 && !receipt?.success) {
      const reason = receipt?.errorReason ?? tryDecodeHeader<PaymentRequired>(second.headers.get(HEADER_PAYMENT_REQUIRED))?.error ?? "payment_failed";
      throw new MerxError(reason, `Payment was not accepted: ${reason}`, 402);
    }
    const output = await this.readOutput<T>(second);
    return { output, receipt, paid: receipt?.success ? option.amount : null };
  }

  private pickRequirement(accepts: PaymentRequirements[]): PaymentRequirements | undefined {
    const usdg = this.network.usdg;
    return accepts.find(
      (a) =>
        a.scheme === "exact" &&
        a.network === this.network.caip2 &&
        typeof a.asset === "string" &&
        a.asset.toLowerCase() === usdg.address.toLowerCase() &&
        a.extra?.name === usdg.name &&
        a.extra?.version === usdg.version &&
        /^\d+$/.test(a.amount) &&
        Number.isFinite(a.maxTimeoutSeconds) &&
        a.maxTimeoutSeconds > 0 &&
        a.maxTimeoutSeconds <= 3600 &&
        (() => {
          try {
            getAddress(a.payTo);
            return true;
          } catch {
            return false;
          }
        })(),
    );
  }

  private async readOutput<T>(res: Response): Promise<T> {
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new MerxError("invalid_response", `Seller returned non-JSON (HTTP ${res.status})`, res.status);
    }
    if (!res.ok) {
      const code = (body as { error?: string } | null)?.error ?? "request_failed";
      throw new MerxError(code, `Request failed (HTTP ${res.status}): ${code}`, res.status);
    }
    return body as T;
  }
}

export { decodeHeader, encodeHeader };

/** Each benchmarked skill's accuracy in the mode buyers get by default. */
export function accuracyBySkill(report: ArenaReport): Map<string, SkillAccuracy> {
  const out = new Map<string, SkillAccuracy>();
  for (const r of report.ranking) {
    const { correct, total } = r?.served?.score ?? {};
    if (typeof r?.skill !== "string" || !Number.isInteger(correct) || !Number.isInteger(total) || (total as number) <= 0) continue;
    out.set(r.skill, { accuracy: (correct as number) / (total as number), correct: correct as number, cases: total as number, at: report.at });
  }
  return out;
}
