import { robinhood, robinhoodTestnet } from "viem/chains";
import type { Chain } from "viem";
import type { Address } from "./types.ts";

export interface Network {
  key: "robinhood" | "robinhood-testnet";
  chain: Chain;
  chainId: number;
  caip2: string;
  explorerUrl: string;
  /** USDG (Global Dollar). EIP-712 domain verified against DOMAIN_SEPARATOR() on-chain. */
  usdg: { address: Address; decimals: number; name: string; version: string };
}

export const ROBINHOOD: Network = {
  key: "robinhood",
  chain: robinhood,
  chainId: 4663,
  caip2: "eip155:4663",
  explorerUrl: "https://robinhoodchain.blockscout.com",
  usdg: { address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", decimals: 6, name: "Global Dollar", version: "1" },
};

/** The mainnet Merx Agent settles on (chain 4663). Same object as `ROBINHOOD`. */
export const MAINNET: Network = ROBINHOOD;

export const ROBINHOOD_TESTNET: Network = {
  key: "robinhood-testnet",
  chain: robinhoodTestnet,
  chainId: 46630,
  caip2: "eip155:46630",
  explorerUrl: "https://explorer.testnet.chain.robinhood.com",
  usdg: { address: "0x7E955252E15c84f5768B83c41a71F9eba181802F", decimals: 6, name: "Global Dollar", version: "1" },
};

export const NETWORKS: readonly Network[] = [ROBINHOOD, ROBINHOOD_TESTNET];

/** Canonical ERC-8004 IdentityRegistry on Robinhood Chain mainnet. */
export const ERC8004_IDENTITY_REGISTRY: Address = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";

export function networkByCaip2(caip2: string): Network | undefined {
  return NETWORKS.find((n) => n.caip2 === caip2);
}

export function networkByKey(key: Network["key"]): Network {
  const n = NETWORKS.find((x) => x.key === key);
  if (!n) throw new Error(`Unknown network: ${key}`);
  return n;
}

export function chainIdFromCaip2(caip2: string): number | null {
  const m = /^eip155:(\d+)$/.exec(caip2);
  return m ? Number(m[1]) : null;
}

export function explorerTxUrl(network: Network, hash: string) {
  return `${network.explorerUrl}/tx/${hash}`;
}
