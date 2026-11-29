// Settlement chain parameters (verified against the public RPC: eth_chainId = 0x1237). `name` is what the site displays.

export const ROBINHOOD_CHAIN = {
  id: 4663,
  hexId: "0x1237",
  name: "Chain 4663",
  rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
  explorerUrl: "https://robinhoodchain.blockscout.com",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  caip2: "eip155:4663",
} as const;

export interface LatestBlock {
  number: number;
  timestamp: number;
  baseFeeGwei: number;
  txCount: number;
}

/** Reads the latest block through Merx Agent's cached proxy, so visitors never hit the public RPC directly. */
export async function fetchLatestBlock(signal?: AbortSignal): Promise<LatestBlock> {
  const res = await fetch("/api/v1/chain/head", { signal });
  if (!res.ok) throw new Error(`chain head ${res.status}`);
  const body = (await res.json()) as { number: number; timestamp: number; baseFeeGwei: number; txCount: number };
  return { number: body.number, timestamp: body.timestamp, baseFeeGwei: body.baseFeeGwei, txCount: body.txCount };
}

export function explorerBlockUrl(n: number) {
  return `${ROBINHOOD_CHAIN.explorerUrl}/block/${n}`;
}

export function explorerAddressUrl(address: string) {
  return `${ROBINHOOD_CHAIN.explorerUrl}/address/${address}`;
}
