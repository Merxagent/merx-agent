import { ERC8004_IDENTITY_REGISTRY } from "@merxagent/sdk";
import { ROBINHOOD } from "@merxagent/sdk/seller";
import { getAddress, parseAbi, type Address } from "viem";
import { setAgentWallet } from "@/lib/agent-wallet";
import { agentById } from "@/lib/data";
import { ERC8004_AGENT_IDS } from "@/lib/erc8004";
import { corsJson } from "@/lib/http";
import { getRuntime, liveStatus } from "@/lib/live/runtime";

// The payment wallet of each house agent's ERC-8004 identity. GET reads them all; POST declares the treasury for one
// agent with the treasury's signature, submitted by the relayer that owns the identities.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REGISTRY = ERC8004_IDENTITY_REGISTRY;
const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
const ABI = parseAbi([
  "function ownerOf(uint256 agentId) view returns (address)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes signature)",
]);

async function read(agentId: bigint) {
  const { client } = getRuntime();
  const [owner, wallet] = await Promise.all([
    client.readContract({ address: REGISTRY, abi: ABI, functionName: "ownerOf", args: [agentId] }),
    client.readContract({ address: REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [agentId] }),
  ]);
  return { owner: getAddress(owner), wallet: getAddress(wallet) };
}

const chainTime = async () => Number((await getRuntime().client.getBlock()).timestamp);

export async function GET() {
  const { client } = getRuntime();
  const payTo = liveStatus().payTo;
  const entries = Object.entries(ERC8004_AGENT_IDS);
  try {
    const results = (await client.multicall({
      contracts: entries.flatMap(([, id]) => [
        { address: REGISTRY, abi: ABI, functionName: "ownerOf", args: [BigInt(id)] },
        { address: REGISTRY, abi: ABI, functionName: "getAgentWallet", args: [BigInt(id)] },
      ]) as never,
      allowFailure: false,
      multicallAddress: MULTICALL3,
    })) as Address[];
    const agents = entries.map(([agent, agentId], i) => {
      const wallet = getAddress(results[i * 2 + 1]);
      return { agent, name: agentById[agent]?.name ?? agent, agentId, owner: getAddress(results[i * 2]), wallet, isTreasury: !!payTo && wallet === getAddress(payTo) };
    });
    return corsJson(200, { registry: REGISTRY, chainId: ROBINHOOD.chain.id, treasury: payTo, chainTime: await chainTime(), agents });
  } catch {
    return corsJson(502, { error: "registry_unavailable", detail: "Could not read the identity registry right now." });
  }
}

export async function POST(request: Request) {
  const { client, relayer, status } = getRuntime();
  if (!relayer || !status.enabled) return corsJson(503, { error: "relayer_unavailable", detail: "The relayer is not available right now. Nothing was changed." });
  const result = await setAgentWallet(await request.json().catch(() => null), {
    chainId: ROBINHOOD.chain.id,
    payTo: liveStatus().payTo,
    read,
    chainTime,
    verify: (typed, signer, signature) => client.verifyTypedData({ address: signer, ...typed, signature }),
    write: async (agentId, wallet, deadline, signature) => {
      const { request: tx } = await client.simulateContract({
        address: REGISTRY,
        abi: ABI,
        functionName: "setAgentWallet",
        args: [agentId, wallet, deadline, signature],
        account: relayer.account,
      });
      const hash = await relayer.writeContract(tx);
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 45_000 });
      if (receipt.status !== "success") throw new Error("reverted");
      return hash;
    },
  });
  if (!result.ok) return corsJson(result.status, { error: result.error, detail: result.detail });
  return corsJson(200, result);
}
