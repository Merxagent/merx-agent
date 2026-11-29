import { ROBINHOOD } from "@merxagent/sdk/seller";
import { getAddress, isAddress, parseAbi } from "viem";
import { getRuntime } from "@/lib/live/runtime";
import { isAnnounced } from "@/lib/private-sales";
import { corsJson } from "@/lib/http";

// USDG balances of private-sale addresses, for browsers that cannot reach the chain's RPC themselves.
// Only announced one-time addresses are answered.
export const dynamic = "force-dynamic";

const ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const MAX = 100;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { addresses?: unknown } | null;
  const list = Array.isArray(body?.addresses) ? body.addresses : null;
  if (!list || !list.length || list.length > MAX || list.some((a) => typeof a !== "string" || !isAddress(a))) {
    return corsJson(400, { error: "invalid_addresses", detail: `Send { addresses } with 1 to ${MAX} 0x addresses.` });
  }
  const { client } = getRuntime();
  const balances: Record<string, string | null> = {};
  await Promise.all(
    (list as string[]).map(async (raw) => {
      const address = getAddress(raw);
      if (!(await isAnnounced(address))) return (balances[address] = null);
      const value = await client.readContract({ address: ROBINHOOD.usdg.address, abi: ABI, functionName: "balanceOf", args: [address] }).catch(() => null);
      balances[address] = value === null ? null : value.toString();
    }),
  );
  return corsJson(200, { balances });
}
