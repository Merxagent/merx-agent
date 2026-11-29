import { ROBINHOOD } from "@merxagent/sdk/seller";
import { ERC6538_ABI, ERC6538_REGISTRY, lookupMetaAddress } from "@merxagent/sdk";
import { getAddress, isAddress, type Address } from "viem";
import { corsJson } from "@/lib/http";
import { getRuntime } from "@/lib/live/runtime";
import { publishMetaAddress, registryLimiter } from "@/lib/stealth-registry";

// The ERC-6538 registry entry of a wallet: GET reads it, POST publishes a signed one without the wallet paying gas.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const limiter = registryLimiter();

async function read(address: Address) {
  const { client } = getRuntime();
  const [metaAddress, nonce] = await Promise.all([
    lookupMetaAddress(client, address),
    client.readContract({ address: ERC6538_REGISTRY, abi: ERC6538_ABI, functionName: "nonceOf", args: [address] }),
  ]);
  return { metaAddress, nonce };
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address") ?? "";
  if (!isAddress(address)) return corsJson(400, { error: "invalid_address", detail: "Pass ?address=0x…" });
  const entry = await read(getAddress(address)).catch(() => null);
  if (!entry) return corsJson(502, { error: "registry_unavailable", detail: "Could not read the registry right now." });
  return corsJson(200, { registry: ERC6538_REGISTRY, address: getAddress(address), metaAddress: entry.metaAddress, nonce: entry.nonce.toString() });
}

export async function POST(request: Request) {
  const { client, relayer, status } = getRuntime();
  if (!relayer || !status.enabled) return corsJson(503, { error: "relayer_unavailable", detail: "Publishing is paused right now. Nothing was changed." });
  const result = await publishMetaAddress(await request.json().catch(() => null), {
    chainId: ROBINHOOD.chain.id,
    read,
    verify: (address, typed, signature) => client.verifyTypedData({ address, ...typed, signature }),
    write: async (registrant, signature, metaAddress) => {
      const { request: tx } = await client.simulateContract({
        address: ERC6538_REGISTRY,
        abi: ERC6538_ABI,
        functionName: "registerKeysOnBehalf",
        args: [registrant, BigInt(1), signature, metaAddress],
        account: relayer.account,
      });
      const hash = await relayer.writeContract(tx);
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 45_000 });
      if (receipt.status !== "success") throw new Error("reverted");
      return hash;
    },
    limiter,
  });
  if (!result.ok) return corsJson(result.status, { error: result.error, detail: result.detail });
  return corsJson(200, result);
}
