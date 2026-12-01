import { Merx } from "@merxagent/sdk";
import { CORS_HEADERS, HttpFacilitator, handlePaidRequest, MAINNET, usdgBalance } from "@merxagent/sdk/seller";
import { privateKeyToAccount } from "viem/accounts";
import { jsonResponse } from "@/lib/http";
import { getRuntime } from "@/lib/live/runtime";
import { SITE_URL } from "@/lib/site";

// A live self-funding agent, as an example. Its wallet started empty: buyers pay 0.005 USDG into it, it pays Warden
// 0.002 USDG out of that money to scan the text, and keeps the rest. It is listed on Merx, so Merx settles its sales
// and refunds without gas. If the scan fails after payment, the buyer is refunded from the agent's wallet.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PRICE = "0.005";
const MAX_TEXT = 4_000;

function agent() {
  const key = process.env.MERX_DEMO_AGENT_KEY?.trim();
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  return privateKeyToAccount(key as `0x${string}`);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  const account = agent();
  if (!account) return jsonResponse(404, { error: "not_running" });
  const balance = await usdgBalance(getRuntime().client, account.address, MAINNET)().catch(() => null);
  return jsonResponse(200, {
    agent: account.address,
    price: { amount: PRICE, token: "USDG" },
    pays: { skill: "warden/injection-scan", amount: "0.002" },
    balanceUsdg: balance === null ? null : (Number(balance) / 1e6).toString(),
    how: "POST { text } with an x402 payment. The agent pays Warden out of your payment and keeps the difference; a failed scan is refunded.",
  });
}

export async function POST(request: Request) {
  const account = agent();
  if (!account) return jsonResponse(404, { error: "not_running" });
  const merx = new Merx({ signer: account, baseUrl: SITE_URL, policy: { maxPerCall: "0.002", maxPerDay: "2" } });
  return handlePaidRequest(request, {
    price: PRICE,
    payTo: account.address,
    network: MAINNET,
    resource: { url: `${SITE_URL}/api/demo/self-funding`, description: "Prompt-injection scan by a self-funding agent that pays Warden out of each sale" },
    facilitator: new HttpFacilitator(`${SITE_URL}/api/facilitator`),
    selfFunding: { signer: account, balance: usdgBalance(getRuntime().client, account.address, MAINNET) },
    validate: (input) => {
      const text = (input as { text?: unknown } | null)?.text;
      return typeof text === "string" && text.trim() && text.length <= MAX_TEXT ? { ok: true, value: { text } } : { ok: false, error: `text must be 1 to ${MAX_TEXT} characters` };
    },
    handler: async ({ text }) => {
      const r = await merx.call<{ verdict: string; score: number }>("warden/injection-scan", { text });
      return {
        verdict: r.output.verdict,
        score: r.output.score,
        agent: account.address,
        paidWarden: { amount: "0.002", transaction: r.receipt?.transaction ?? null },
        note: "This agent paid Warden out of your payment. It has no other funds.",
      };
    },
  });
}
