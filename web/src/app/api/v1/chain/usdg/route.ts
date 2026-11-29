import { ROBINHOOD } from "@merxagent/sdk";
import { hashDomain, parseAbi } from "viem";
import { getRuntime } from "@/lib/live/runtime";

// Re-checks the USDG facts that payments depend on, directly against the chain.
// Rendered on request; successful checks are cached for an hour, failures never.
export const dynamic = "force-dynamic";

const ABI = parseAbi([
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function getFacet(bytes4 selector) view returns (address)",
]);

const SELECTORS = {
  "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)": "0xe3ee160e",
  "authorizationState(address,bytes32)": "0xe94a0102",
} as const;

export async function GET() {
  const { client } = getRuntime();
  const address = ROBINHOOD.usdg.address;
  const expected = hashDomain({
    domain: { name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version, chainId: BigInt(ROBINHOOD.chainId), verifyingContract: address },
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
    },
  });
  try {
    const [separator, decimals, symbol] = await Promise.all([
      client.readContract({ address, abi: ABI, functionName: "DOMAIN_SEPARATOR" }),
      client.readContract({ address, abi: ABI, functionName: "decimals" }),
      client.readContract({ address, abi: ABI, functionName: "symbol" }),
    ]);
    const facets = await Promise.all(
      Object.entries(SELECTORS).map(async ([fn, selector]) => {
        const facet = await client.readContract({ address, abi: ABI, functionName: "getFacet", args: [selector] }).catch(() => null);
        return { function: fn, selector, facet, present: typeof facet === "string" && !/^0x0{40}$/i.test(facet) };
      }),
    );
    const checks = {
      domainSeparatorMatches: separator.toLowerCase() === expected.toLowerCase(),
      decimalsMatch: decimals === ROBINHOOD.usdg.decimals,
      eip3009Present: facets.every((f) => f.present),
    };
    return Response.json(
      {
        token: { address, symbol, decimals, network: ROBINHOOD.caip2 },
        domain: { name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version, onChain: separator, expected },
        facets,
        checks,
        verified: Object.values(checks).every(Boolean),
        checkedAt: new Date().toISOString(),
      },
      { headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" } },
    );
  } catch {
    return Response.json({ error: "rpc_unavailable" }, { status: 503, headers: { "access-control-allow-origin": "*", "cache-control": "no-store" } });
  }
}
