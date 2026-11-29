// Scope · explains transactions and inspects tokens on chain 4663 by reading the chain at call time.

import {
  decodeEventLog,
  formatEther,
  formatUnits,
  getAddress,
  maxUint256,
  parseAbi,
  toFunctionSelector,
  zeroAddress,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
} from "viem";
import { trimDecimalZeros } from "../decimal.ts";

type Reader = Pick<PublicClient, "getTransaction" | "getTransactionReceipt" | "getBlock" | "readContract" | "getCode" | "getStorageAt">;

const TOKEN = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function nonces(address) view returns (uint256)",
  "function authorizationState(address, bytes32) view returns (bool)",
]);

const EVENTS = parseAbi([
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event Approval(address indexed owner, address indexed spender, uint256 value)",
  "event ApprovalForAll(address indexed owner, address indexed operator, bool approved)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
]);
const NFT_TRANSFER = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"]);

const METHODS = Object.fromEntries(
  [
    "transfer(address,uint256)",
    "approve(address,uint256)",
    "transferFrom(address,address,uint256)",
    "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)",
    "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,bytes)",
    "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)",
    "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
    "multicall(bytes[])",
    "multicall(uint256,bytes[])",
    "aggregate3((address,bool,bytes)[])",
    "execute(bytes,bytes[],uint256)",
    "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)",
    "swapExactETHForTokens(uint256,address[],address,uint256)",
    "swapExactTokensForETH(uint256,uint256,address[],address,uint256)",
    "exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))",
    "exactInput((bytes,address,uint256,uint256,uint256))",
    "deposit()",
    "withdraw(uint256)",
    "setApprovalForAll(address,bool)",
    "safeTransferFrom(address,address,uint256)",
    "safeTransferFrom(address,address,uint256,bytes)",
    "mint(address,uint256)",
    "burn(uint256)",
    "register(string)",
  ].map((sig) => [toFunctionSelector(`function ${sig}`), sig.slice(0, sig.indexOf("("))]),
);

/**
 * A call the contract itself rejected (it reverted or has no such function) means "not supported". Anything else,
 * such as a busy RPC, is rethrown so the skill fails, and the buyer is not charged, instead of answering wrongly.
 */
export function onlyReverts<T>(fallback: T) {
  return (e: unknown): T => {
    for (let c = e as { name?: string; cause?: unknown } | undefined; c; c = c.cause as typeof c) {
      if (c.name === "ContractFunctionRevertedError" || c.name === "ContractFunctionZeroDataError") return fallback;
    }
    throw e;
  };
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const trim = trimDecimalZeros;

interface TokenMeta {
  symbol: string;
  decimals: number;
}

async function tokenMeta(client: Reader, address: Address): Promise<TokenMeta> {
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: TOKEN, functionName: "symbol" }).catch(onlyReverts("?")),
    client.readContract({ address, abi: TOKEN, functionName: "decimals" }).catch(onlyReverts(18)),
  ]);
  return { symbol: String(symbol).slice(0, 16), decimals: Number(decimals) };
}

export interface TxExplanation {
  hash: Hex;
  network: string;
  status: "success" | "failed";
  block: number;
  time: string;
  from: Address;
  to: Address | null;
  kind: "transfer" | "contract_call" | "contract_creation";
  method: { selector: Hex | null; name: string | null };
  value: string;
  fee: string;
  tokenTransfers: { token: Address; symbol: string; from: Address; to: Address; amount: string }[];
  nftTransfers: { token: Address; from: Address; to: Address; tokenId: string }[];
  approvals: { token: Address; symbol: string; owner: Address; spender: Address; amount: string; unlimited: boolean }[];
  authorizations: number;
  summary: string[];
  risks: string[];
}

export async function explainTransaction(client: Reader, hash: Hex, network: string): Promise<TxExplanation> {
  const [tx, receipt] = await Promise.all([client.getTransaction({ hash }), client.getTransactionReceipt({ hash })]);
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  const selector = tx.input && tx.input.length >= 10 ? (tx.input.slice(0, 10) as Hex) : null;
  const toCode = tx.to ? await client.getCode({ address: tx.to }) : undefined;
  const kind: TxExplanation["kind"] = !tx.to ? "contract_creation" : selector || (toCode && toCode !== "0x") ? "contract_call" : "transfer";

  const metas = new Map<string, Promise<TokenMeta>>();
  const meta = (a: Address) => {
    const k = a.toLowerCase();
    if (!metas.has(k)) metas.set(k, metas.size < 12 ? tokenMeta(client, a) : Promise.resolve({ symbol: "?", decimals: 18 }));
    return metas.get(k)!;
  };

  const tokenTransfers: TxExplanation["tokenTransfers"] = [];
  const nftTransfers: TxExplanation["nftTransfers"] = [];
  const approvals: TxExplanation["approvals"] = [];
  const risks: string[] = [];
  let authorizations = 0;

  for (const log of receipt.logs as Log[]) {
    const token = getAddress(log.address);
    if (log.topics.length === 4) {
      try {
        const e = decodeEventLog({ abi: NFT_TRANSFER, data: log.data, topics: log.topics });
        nftTransfers.push({ token, from: e.args.from, to: e.args.to, tokenId: e.args.tokenId.toString() });
        continue;
      } catch {
        // Not an ERC-721 transfer; try the other events below.
      }
    }
    let e;
    try {
      e = decodeEventLog({ abi: EVENTS, data: log.data, topics: log.topics });
    } catch {
      continue;
    }
    if (e.eventName === "Transfer") {
      const m = await meta(token);
      tokenTransfers.push({ token, symbol: m.symbol, from: e.args.from, to: e.args.to, amount: trim(formatUnits(e.args.value, m.decimals)) });
    } else if (e.eventName === "Approval") {
      const m = await meta(token);
      const unlimited = e.args.value >= maxUint256 / BigInt(2);
      approvals.push({ token, symbol: m.symbol, owner: e.args.owner, spender: e.args.spender, amount: unlimited ? "unlimited" : trim(formatUnits(e.args.value, m.decimals)), unlimited });
      if (unlimited) risks.push(`Grants ${short(e.args.spender)} unlimited spending of ${short(e.args.owner)}'s ${m.symbol}`);
    } else if (e.eventName === "ApprovalForAll" && e.args.approved) {
      risks.push(`Gives ${short(e.args.operator)} control of every token in collection ${short(token)} owned by ${short(e.args.owner)}`);
    } else if (e.eventName === "AuthorizationUsed") {
      authorizations++;
    }
  }

  const fee = receipt.gasUsed * (receipt.effectiveGasPrice ?? BigInt(0));
  const methodName = selector ? (METHODS[selector] ?? null) : null;
  const summary: string[] = [];
  if (receipt.status !== "success") {
    summary.push(`The transaction failed; nothing it attempted took effect, but ${short(tx.from)} still paid the fee.`);
    risks.push("Failed transaction");
  }
  if (kind === "contract_creation") summary.push(`${short(tx.from)} deployed a contract at ${receipt.contractAddress ? short(receipt.contractAddress) : "an unknown address"}.`);
  if (tx.value > BigInt(0)) summary.push(`${short(tx.from)} sent ${trim(formatEther(tx.value))} ETH to ${tx.to ? short(tx.to) : "a new contract"}.`);
  for (const t of tokenTransfers.slice(0, 6)) {
    const verb = t.from === zeroAddress ? `${t.amount} ${t.symbol} was minted to ${short(t.to)}` : t.to === zeroAddress ? `${short(t.from)} burned ${t.amount} ${t.symbol}` : `${short(t.from)} paid ${t.amount} ${t.symbol} to ${short(t.to)}`;
    summary.push(`${verb}${authorizations && methodName?.endsWith("WithAuthorization") ? " through a signed EIP-3009 authorization (gas paid by the submitter)" : ""}.`);
  }
  if (tokenTransfers.length > 6) summary.push(`…and ${tokenTransfers.length - 6} more token transfers.`);
  for (const n of nftTransfers.slice(0, 3)) summary.push(`NFT #${n.tokenId} of ${short(n.token)} moved from ${short(n.from)} to ${short(n.to)}.`);
  for (const a of approvals.slice(0, 3)) summary.push(`${short(a.owner)} approved ${short(a.spender)} to spend ${a.amount} ${a.symbol}.`);
  if (kind === "contract_call" && !summary.length) summary.push(`${short(tx.from)} called ${methodName ?? (selector ? `function ${selector}` : "a contract")} on ${short(tx.to!)} without moving tokens.`);
  summary.push(`Fee: ${trim(formatEther(fee))} ETH.`);

  return {
    hash,
    network,
    status: receipt.status === "success" ? "success" : "failed",
    block: Number(receipt.blockNumber),
    time: new Date(Number(block.timestamp) * 1000).toISOString(),
    from: tx.from,
    to: tx.to ?? null,
    kind,
    method: { selector, name: methodName },
    value: trim(formatEther(tx.value)),
    fee: trim(formatEther(fee)),
    tokenTransfers,
    nftTransfers,
    approvals,
    authorizations,
    summary,
    risks,
  };
}

const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
const slotAddress = (v: Hex | undefined) => (v && BigInt(v) !== BigInt(0) ? getAddress(`0x${v.slice(-40)}`) : null);

export interface TokenReport {
  address: Address;
  network: string;
  isContract: boolean;
  standard: "ERC-20" | "unknown";
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
  holder: { address: Address; balance: string; percentOfSupply: number | null } | null;
  features: { permit: boolean; transferWithAuthorization: boolean; pausable: boolean; paused: boolean | null };
  control: { owner: Address | null; proxy: { implementation: Address; admin: Address | null } | null };
  risks: string[];
}

export async function inspectToken(client: Reader, token: Address, holder: Address | null, network: string): Promise<TokenReport> {
  const code = await client.getCode({ address: token });
  const isContract = !!code && code !== "0x";
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address: token, abi: TOKEN, functionName, args } as never).then((v) => v as T).catch(onlyReverts<T | null>(null));

  const [name, symbol, decimals, supply, owner, paused, domain, nonce, auth, impl, admin, balance] = await Promise.all([
    read<string>("name"),
    read<string>("symbol"),
    read<number>("decimals"),
    read<bigint>("totalSupply"),
    read<Address>("owner"),
    read<boolean>("paused"),
    read<Hex>("DOMAIN_SEPARATOR"),
    read<bigint>("nonces", [zeroAddress]),
    read<boolean>("authorizationState", [zeroAddress, `0x${"0".repeat(64)}`]),
    isContract ? client.getStorageAt({ address: token, slot: IMPLEMENTATION_SLOT }) : undefined,
    isContract ? client.getStorageAt({ address: token, slot: ADMIN_SLOT }) : undefined,
    holder ? read<bigint>("balanceOf", [holder]) : Promise.resolve(null),
  ]);

  const isErc20 = isContract && symbol !== null && decimals !== null && supply !== null;
  const dec = decimals === null ? null : Number(decimals);
  const implementation = slotAddress(impl);
  const ownerAddress = owner && owner !== zeroAddress ? owner : null;
  const risks: string[] = [];
  if (!isContract) risks.push("No contract at this address");
  else if (!isErc20) risks.push("Does not answer the basic ERC-20 calls");
  if (implementation) risks.push("Upgradeable proxy: its admin can replace the token's code");
  if (ownerAddress) risks.push(`Has an owner (${short(ownerAddress)}) with special rights`);
  if (paused !== null) risks.push(paused ? "Transfers are paused right now" : "Transfers can be paused");
  if (supply === BigInt(0)) risks.push("Total supply is zero");

  return {
    address: token,
    network,
    isContract,
    standard: isErc20 ? "ERC-20" : "unknown",
    name: name ? String(name).slice(0, 64) : null,
    symbol: symbol ? String(symbol).slice(0, 16) : null,
    decimals: dec,
    totalSupply: supply !== null && dec !== null ? trim(formatUnits(supply, dec)) : null,
    holder:
      holder && balance !== null && dec !== null
        ? { address: holder, balance: trim(formatUnits(balance, dec)), percentOfSupply: supply ? Math.round(Number((balance * BigInt(1_000_000)) / supply)) / 10_000 : null }
        : null,
    features: { permit: domain !== null && nonce !== null, transferWithAuthorization: auth !== null, pausable: paused !== null, paused },
    control: { owner: ownerAddress, proxy: implementation ? { implementation, admin: slotAddress(admin) } : null },
    risks,
  };
}
