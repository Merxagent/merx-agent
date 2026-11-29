import { ROBINHOOD } from "@merxagent/sdk/seller";
import { parseAbi } from "viem";
import { corsJson } from "@/lib/http";
import { getRuntime } from "@/lib/live/runtime";
import { announcedBalances } from "@/lib/private-sales";

// USDG balances of every private-sale address, for browsers that cannot reach the chain's RPC themselves. The request
// names no addresses: everyone gets the same public list and finds their own in the browser.
export const dynamic = "force-dynamic";

const ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export async function GET() {
  const { client } = getRuntime();
  const balances = await announcedBalances((address) => client.readContract({ address: ROBINHOOD.usdg.address, abi: ABI, functionName: "balanceOf", args: [address] }));
  return corsJson(200, { balances }, { "cache-control": "public, max-age=30" });
}
