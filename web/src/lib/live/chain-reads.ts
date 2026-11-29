// Tally · on-chain reads. The client is injected so this can be tested offline.

import { formatGwei, formatUnits, getAddress, isAddress, parseAbi, type Address, type PublicClient } from "viem";
import type { CreditRecord } from "./priors.ts";

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const ERC721 = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

export interface ChainReads {
  usdg: Address;
  usdgDecimals: number;
  identityRegistry: Address;
}

type Reader = Pick<PublicClient, "getBalance" | "getTransactionCount" | "getCode" | "readContract" | "getBlock">;

export interface WalletProfile {
  address: Address;
  network: string;
  type: "wallet" | "contract";
  eth: string;
  usdg: string;
  transactions: number;
  agentIdentities: number | null;
  labels: string[];
  /** The address's agents' loan record on Priors, or null when Priors could not be read. Absent in plain chain reads. */
  credit?: CreditRecord | null;
}

export function parseAddress(value: unknown): Address | null {
  return typeof value === "string" && isAddress(value, { strict: false }) ? getAddress(value) : null;
}

export async function profileWallet(client: Reader, cfg: ChainReads, address: Address, network: string): Promise<WalletProfile> {
  const [wei, nonce, code, usdg, identities] = await Promise.all([
    client.getBalance({ address }),
    client.getTransactionCount({ address }),
    client.getCode({ address }),
    client.readContract({ address: cfg.usdg, abi: ERC20, functionName: "balanceOf", args: [address] }),
    client.readContract({ address: cfg.identityRegistry, abi: ERC721, functionName: "balanceOf", args: [address] }).catch(() => null),
  ]);
  const isContract = !!code && code !== "0x";
  const labels: string[] = [];
  if (isContract) labels.push("contract");
  if (!isContract && nonce === 0 && wei === BigInt(0)) labels.push("unused");
  else if (nonce === 0) labels.push("receive-only");
  if (nonce >= 100) labels.push("active");
  if (usdg > BigInt(0)) labels.push("holds-usdg");
  if (identities !== null && identities > BigInt(0)) labels.push("erc8004-agent-owner");
  return {
    address,
    network,
    type: isContract ? "contract" : "wallet",
    eth: formatUnits(wei, 18),
    usdg: formatUnits(usdg, cfg.usdgDecimals),
    transactions: nonce,
    agentIdentities: identities === null ? null : Number(identities),
    labels,
  };
}

export interface ChainSnapshot {
  network: string;
  blockNumber: number;
  timestamp: number;
  avgBlockTimeSeconds: number;
  baseFeeGwei: string;
  gasUsed: string;
  gasLimit: string;
  transactionsInBlock: number;
  sampledBlocks: number;
}

export async function chainSnapshot(client: Reader, network: string, sample: number): Promise<ChainSnapshot> {
  const latest = await client.getBlock({ blockTag: "latest" });
  const span = BigInt(Math.max(1, Math.min(sample, 1000)));
  const older = await client.getBlock({ blockNumber: latest.number > span ? latest.number - span : BigInt(0) });
  const blocks = Number(latest.number - older.number) || 1;
  const seconds = Number(latest.timestamp - older.timestamp);
  return {
    network,
    blockNumber: Number(latest.number),
    timestamp: Number(latest.timestamp),
    avgBlockTimeSeconds: Math.round((seconds / blocks) * 1000) / 1000,
    baseFeeGwei: formatGwei(latest.baseFeePerGas ?? BigInt(0)),
    gasUsed: latest.gasUsed.toString(),
    gasLimit: latest.gasLimit.toString(),
    transactionsInBlock: latest.transactions.length,
    sampledBlocks: blocks,
  };
}
