import { ROBINHOOD } from "@merxagent/sdk";
import { formatEther } from "viem";
import { aiConfig, sharedBrain } from "@/lib/live/ai";
import { sharedLedger } from "@/lib/live/ai-cost";
import { privateCallCount } from "@/lib/buyer-privacy";
import { grokConfig, sharedGrok } from "@/lib/live/grok";
import { getRuntime, liveStatus, LOW_GAS_SETTLEMENTS, settlementReady, settlementsLeft } from "@/lib/live/runtime";
import { LIVE_SKILLS } from "@/lib/live/skills";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = liveStatus();
  const relayer = getRuntime().facilitator.relayerAddress;
  const settlement = await settlementReady().catch(() => ({ ready: false, relayerWei: null }));
  const ai = aiConfig();
  const usage = sharedBrain().budget.snapshot();
  const grok = grokConfig();
  const grokBrain = sharedGrok();
  const privateCalls = await privateCallCount(30).catch(() => null);
  return Response.json(
    {
      enabled: status.enabled,
      acceptingPayments: status.enabled && settlement.ready,
      network: ROBINHOOD.caip2,
      asset: { symbol: "USDG", address: ROBINHOOD.usdg.address, decimals: ROBINHOOD.usdg.decimals },
      payTo: status.payTo,
      settlement: {
        mode: status.settlement,
        relayer,
        relayerGasEth: settlement.relayerWei === null ? null : formatEther(settlement.relayerWei),
        settlementsLeft: settlementsLeft(settlement.relayerWei),
        lowGas: (settlementsLeft(settlement.relayerWei) ?? Infinity) < LOW_GAS_SETTLEMENTS,
      },
      facilitator: `${SITE_URL}/api/facilitator`,
      // Hybrid skills: rules always answer; Claude adds its judgement while this is enabled and the day's calls last.
      ai: { enabled: ai.enabled, model: ai.enabled ? ai.model : null, callsToday: usage.used, dailyLimits: usage.limits },
      grok: {
        enabled: grok.enabled,
        model: grok.enabled ? grok.model : null,
        callsToday: grokBrain.budget.snapshot().used,
        xSearchesToday: grokBrain.searchBudget.snapshot().used,
        dailyLimits: { calls: grok.limits, xSearches: grok.searchLimits },
      },
      // What the AI behind the skills actually cost over the last 7 days, per skill: Claude from its token counts, Grok as billed.
      aiCost: sharedLedger().summary(7),
      // Paid calls made in buyers' private mode over the last 30 days: the only figure published about them.
      privateCalls30d: privateCalls,
      skills: Object.values(LIVE_SKILLS).map((k) => ({ id: k.key, price: k.price, endpoint: `${SITE_URL}/api/x402/${k.key}` })),
    },
    { headers: { "access-control-allow-origin": "*", "cache-control": "no-store" } },
  );
}
