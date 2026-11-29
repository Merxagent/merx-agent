// Grok (xAI) alongside Claude:
//   * backup: when Claude is off, over budget, refuses or fails, Grok answers the same request;
//   * panel: security skills ask both at once and keep the more cautious reading;
//   * X search: live posts from X, which only Grok can read, for Herald's X Pulse skill.
//
// Configuration (environment):
//   XAI_API_KEY                 enables Grok
//   MERX_GROK_MODEL             model id, default grok-4.7
//   MERX_GROK_DAILY_CALLS       Grok judgement calls per UTC day for paid calls, default 300
//   MERX_GROK_TRIAL_DAILY_CALLS the same for free trials and Studio tests, default 60
//   MERX_X_SEARCH_DAILY         X searches per UTC day for paid calls, default 40 (each one costs roughly $0.10 to $0.20)
//   MERX_X_SEARCH_TRIAL_DAILY   X searches per UTC day for free trials and Studio tests, default 10

import * as z from "zod/v4";
import { AiBudget, envCount, type AiAnswer, type AiRequest, type AiTier, type Brain, type TierCounts } from "./ai.ts";
import { sharedLedger, type CostLedger } from "./ai-cost.ts";

export const DEFAULT_GROK_MODEL = "grok-4.7";
const ENDPOINT = "https://api.x.ai/v1/responses";

export function grokConfig() {
  return {
    enabled: !!process.env.XAI_API_KEY?.trim(),
    model: process.env.MERX_GROK_MODEL?.trim() || DEFAULT_GROK_MODEL,
    limits: { paid: envCount(process.env.MERX_GROK_DAILY_CALLS, 300), trial: envCount(process.env.MERX_GROK_TRIAL_DAILY_CALLS, 60), holder: 300, eval: 500 } as TierCounts,
    searchLimits: {
      paid: envCount(process.env.MERX_X_SEARCH_DAILY, 40),
      trial: envCount(process.env.MERX_X_SEARCH_TRIAL_DAILY, 10),
      holder: envCount(process.env.MERX_X_SEARCH_HOLDER_DAILY, 30),
      eval: 0,
    } as TierCounts,
  };
}

/** The JSON schema xAI's strict structured output takes, built from the same zod schema Claude uses. */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const json = { ...(z.toJSONSchema(schema) as Record<string, unknown>) };
  delete json.$schema;
  return json;
}

interface ResponsesBody {
  status?: string;
  model?: string;
  error?: unknown;
  output?: { type: string; content?: { type: string; text?: string; annotations?: { type: string; url?: string }[] }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number; cost_in_usd_ticks?: number; server_side_tool_usage_details?: { x_posts_fetched?: number } };
}

/** Final text and cited URLs of a Responses API result. */
export function readResponse(body: ResponsesBody): { text: string; citations: string[] } {
  let text = "";
  const citations = new Set<string>();
  for (const item of body.output ?? []) {
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type !== "output_text") continue;
      text += part.text ?? "";
      for (const a of part.annotations ?? []) if (a.type === "url_citation" && a.url) citations.add(a.url);
    }
  }
  return { text, citations: [...citations] };
}

type Fetch = typeof fetch;

export class GrokBrain implements Brain {
  readonly budget = new AiBudget(() => grokConfig().limits);
  readonly searchBudget = new AiBudget(() => grokConfig().searchLimits);
  readonly stats = { calls: 0, failures: 0, searches: 0, postsFetched: 0, costUsd: 0 };
  private readonly fetchImpl: Fetch;
  readonly ledger: CostLedger;

  constructor(fetchImpl: Fetch = (...a) => fetch(...a), ledger: CostLedger = sharedLedger()) {
    this.fetchImpl = fetchImpl;
    this.ledger = ledger;
  }

  private async call(body: Record<string, unknown>, timeoutMs: number, task: string, tier: AiTier): Promise<ResponsesBody | null> {
    const key = process.env.XAI_API_KEY?.trim();
    if (!key) return null;
    const res = await this.fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const out = (await res.json()) as ResponsesBody;
    // cost_in_usd_ticks is in units of 1e-10 USD.
    const usd = typeof out.usage?.cost_in_usd_ticks === "number" ? out.usage.cost_in_usd_ticks / 1e10 : null;
    if (usd !== null) this.stats.costUsd += usd;
    this.ledger.record({ provider: "grok", task, tier, model: out.model, usd, inputTokens: out.usage?.input_tokens, outputTokens: out.usage?.output_tokens });
    return out.status === "completed" ? out : null;
  }

  private parse<S extends z.ZodType>(schema: S, text: string): z.infer<S> | null {
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      return parsed.success ? (parsed.data as z.infer<S>) : null;
    } catch {
      return null;
    }
  }

  async ask<S extends z.ZodType>(request: AiRequest<S>, tier: AiTier): Promise<AiAnswer<z.infer<S>> | null> {
    const config = grokConfig();
    if (!config.enabled || !this.budget.take(tier)) return null;
    try {
      const body = await this.call(
        {
          model: config.model,
          input: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          text: { format: { type: "json_schema", name: request.task.replace(/[^a-z0-9_]/gi, "_").slice(0, 60), schema: strictSchema(request.schema), strict: true } },
        },
        30_000,
        request.task,
        tier,
      );
      const output = body ? this.parse(request.schema, readResponse(body).text) : null;
      if (!output) {
        this.stats.failures += 1;
        return null;
      }
      this.stats.calls += 1;
      return { output, model: body!.model ?? config.model };
    } catch {
      this.stats.failures += 1;
      return null;
    }
  }

  /** Runs Grok with live X search. The answer comes with the post URLs Grok actually cited. */
  async searchX<S extends z.ZodType>(
    request: AiRequest<S>,
    search: { fromDate: string; handles?: string[] },
    tier: AiTier,
  ): Promise<(AiAnswer<z.infer<S>> & { citations: string[]; postsFetched: number }) | null> {
    const config = grokConfig();
    if (!config.enabled || !this.searchBudget.take(tier)) return null;
    try {
      const tool: Record<string, unknown> = { type: "x_search", from_date: search.fromDate };
      if (search.handles?.length) tool.allowed_x_handles = search.handles;
      const body = await this.call(
        {
          model: config.model,
          input: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          tools: [tool],
          max_turns: 2,
          text: { format: { type: "json_schema", name: request.task.replace(/[^a-z0-9_]/gi, "_").slice(0, 60), schema: strictSchema(request.schema), strict: true } },
        },
        90_000,
        `${request.task} (X search)`,
        tier,
      );
      if (!body) return null;
      const { text, citations } = readResponse(body);
      const output = this.parse(request.schema, text);
      if (!output) return null;
      const postsFetched = body.usage?.server_side_tool_usage_details?.x_posts_fetched ?? 0;
      this.stats.searches += 1;
      this.stats.postsFetched += postsFetched;
      return { output, model: body.model ?? config.model, citations, postsFetched };
    } catch {
      return null;
    }
  }
}

/** Claude first, Grok when Claude has no answer; `askAll` asks both at once for a second opinion. */
export class PanelBrain implements Brain {
  readonly primary: Brain;
  readonly backup: Brain;

  constructor(primary: Brain, backup: Brain) {
    this.primary = primary;
    this.backup = backup;
  }

  async ask<S extends z.ZodType>(request: AiRequest<S>, tier: AiTier): Promise<AiAnswer<z.infer<S>> | null> {
    return (await this.primary.ask(request, tier)) ?? (await this.backup.ask(request, tier));
  }

  async askAll<S extends z.ZodType>(request: AiRequest<S>, tier: AiTier): Promise<AiAnswer<z.infer<S>>[]> {
    const answers = await Promise.all([this.primary.ask(request, tier), this.backup.ask(request, tier)]);
    return answers.filter((a): a is AiAnswer<z.infer<S>> => a !== null);
  }
}

/** The status id of an X post URL, so x.com/i/status/1 and x.com/name/status/1 count as the same post. */
export const statusId = (url: string) => url.match(/^https:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d{5,25})/i)?.[1] ?? null;

let sharedGrokBrain: GrokBrain | null = null;

export function sharedGrok(): GrokBrain {
  sharedGrokBrain ??= new GrokBrain();
  return sharedGrokBrain;
}
