// Server-only wiring for live payments. Configuration comes from environment variables:
//   MERX_PAY_TO                 address that receives USDG for live skills (required to go live)
//   MERX_RELAYER_PRIVATE_KEY    optional gas key; when set, Merx Agent settles payments itself
//   MERX_SETTLEMENT_URLS        optional comma-separated backup settlement endpoints (x402 /settle)
//   ROBINHOOD_RPC_URLS             optional comma-separated RPC override
//   ANTHROPIC_API_KEY              optional; turns on the Claude half of the hybrid skills (see ai.ts)
//   XAI_API_KEY                    optional; Grok as Claude's backup, second opinion and X search (see grok.ts)

import { MerxFacilitator, ERC8004_IDENTITY_REGISTRY, HttpFacilitator, ROBINHOOD } from "@merxagent/sdk/seller";
import { createPublicClient, createWalletClient, fallback, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sharedBrain } from "./ai.ts";
import { persistUsage } from "./ai-usage.ts";
import { persistCost, sharedLedger } from "./ai-cost.ts";
import { PanelBrain, sharedGrok } from "./grok.ts";
import { parseAddress } from "./chain-reads.ts";
import type { LiveContext } from "./skills.ts";

export type Settlement = "relayer" | "provider" | "none";

export interface LiveStatus {
  enabled: boolean;
  payTo: Address | null;
  settlement: Settlement;
  reason?: "payee_not_configured" | "settlement_not_configured";
}

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

function relayerKey(): Hex | null {
  const key = process.env.MERX_RELAYER_PRIVATE_KEY?.trim();
  return key && /^0x[0-9a-fA-F]{64}$/.test(key) ? (key as Hex) : null;
}

function settlementUrls(): string[] {
  return list(process.env.MERX_SETTLEMENT_URLS).filter((u) => /^https:\/\//.test(u));
}

/** Cheap status check from configuration alone; safe to call while rendering pages. */
export function liveStatus(): LiveStatus {
  const payTo = parseAddress(process.env.MERX_PAY_TO);
  const settlement: Settlement = relayerKey() ? "relayer" : settlementUrls().length ? "provider" : "none";
  if (!payTo) return { enabled: false, payTo: null, settlement, reason: "payee_not_configured" };
  if (settlement === "none") return { enabled: false, payTo, settlement, reason: "settlement_not_configured" };
  return { enabled: true, payTo, settlement };
}

function build() {
  const urls = list(process.env.ROBINHOOD_RPC_URLS);
  const rpc = urls.length ? urls : [...ROBINHOOD.chain.rpcUrls.default.http];
  // Fail over quickly: a slow or blocked RPC should cost seconds, not tens of seconds.
  const transport = fallback(
    rpc.map((url) => http(url, { timeout: 6_000, retryCount: 0 })),
    { retryCount: 1 },
  );
  const client = createPublicClient({ chain: ROBINHOOD.chain, transport });
  const key = relayerKey();
  const relayer = key ? createWalletClient({ account: privateKeyToAccount(key), chain: ROBINHOOD.chain, transport }) : undefined;
  const providers = settlementUrls().map((url) => new HttpFacilitator(url, { timeoutMs: 45_000 }));
  const status = liveStatus();
  const facilitator = new MerxFacilitator({
    client,
    relayer,
    providers,
    simulateFrom: status.payTo ?? relayer?.account.address ?? "0x000000000000000000000000000000000000dEaD",
  });
  const context: LiveContext = {
    client,
    reads: { usdg: ROBINHOOD.usdg.address, usdgDecimals: ROBINHOOD.usdg.decimals, identityRegistry: ERC8004_IDENTITY_REGISTRY },
    network: ROBINHOOD.caip2,
    ai: { brain: new PanelBrain(sharedBrain(), sharedGrok()), tier: "paid", x: sharedGrok() },
  };
  return { client, facilitator, status, context, relayer };
}

let runtime: ReturnType<typeof build> | null = null;

export function getRuntime() {
  if (!runtime) {
    runtime = build();
    void persistUsage({ claude: sharedBrain().budget, grok: sharedGrok().budget, xSearch: sharedGrok().searchBudget });
    void persistCost(sharedLedger());
  }
  return runtime;
}

/** Minimum relayer gas balance before new payments are accepted (several settlements at current fees). */
export const MIN_RELAYER_WEI = BigInt(20_000_000_000_000); // 0.00002 ETH

/** Gas one settlement has cost on chain 4663 (measured on mainnet settlements, November 2026). */
export const SETTLEMENT_GAS_WEI = BigInt(1_800_000_000_000); // 0.0000018 ETH
/** Below this many settlements left, the status page and the live API warn that the relayer needs topping up. */
export const LOW_GAS_SETTLEMENTS = 300;

/** Roughly how many more settlements the relayer can pay for, or null when its balance is unknown. */
export const settlementsLeft = (wei: bigint | null) => (wei === null ? null : Number(wei / SETTLEMENT_GAS_WEI));

let gasCache: { at: number; wei: bigint | null } | null = null;

/**
 * Whether settlement can actually happen right now. With a relayer, its gas balance is checked
 * (cached for a minute) so buyers are never asked to sign a payment that cannot settle.
 */
export async function settlementReady(): Promise<{ ready: boolean; relayerWei: bigint | null }> {
  const rt = getRuntime();
  const relayer = rt.facilitator.relayerAddress;
  if (!relayer) return { ready: rt.facilitator.canSettle, relayerWei: null };
  if (!gasCache || Date.now() - gasCache.at > 60_000) {
    const wei = await rt.client.getBalance({ address: relayer }).catch(() => null);
    gasCache = { at: Date.now(), wei };
  }
  return { ready: gasCache.wei !== null && gasCache.wei >= MIN_RELAYER_WEI, relayerWei: gasCache.wei };
}
