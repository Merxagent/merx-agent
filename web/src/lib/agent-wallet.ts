// The payment wallet of each house agent's ERC-8004 identity. The registry stores one "agentWallet" per identity, which
// reputation systems read to count an agent's income. At registration it is the relayer that registered the agent;
// Merx declares the treasury (the pay-to address every house skill is paid to) instead.
//
// The registry only accepts a new wallet with that wallet's own EIP-712 signature, sent by the identity's owner. So the
// treasury signs in the browser and the relayer, which owns the identities, submits it. The server only ever sets the
// treasury it is configured with, and only for Merx's own identities, so a signature can do nothing else.

import { getAddress, isHex, type Address, type Hex } from "viem";
import { ERC8004_IDENTITY_REGISTRY } from "../../sdk/src/networks.ts";
import { ERC8004_AGENT_IDS } from "./erc8004.ts";

/** The registry refuses deadlines more than five minutes ahead. */
export const MAX_DEADLINE_DELAY = 300;
/** Time the relayer needs to get the transaction in before the deadline. */
export const MIN_DEADLINE_LEFT = 20;

export const AGENT_WALLET_TYPES = {
  AgentWalletSet: [
    { name: "agentId", type: "uint256" },
    { name: "newWallet", type: "address" },
    { name: "owner", type: "address" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** The registry's EIP-712 domain, as eip712Domain() returns it on Robinhood Chain. */
export const agentWalletDomain = (chainId: number) => ({ name: "ERC8004IdentityRegistry", version: "1", chainId, verifyingContract: ERC8004_IDENTITY_REGISTRY as Address });

export function agentWalletTypedData(chainId: number, agentId: bigint, newWallet: Address, owner: Address, deadline: bigint) {
  return {
    domain: agentWalletDomain(chainId),
    types: AGENT_WALLET_TYPES,
    primaryType: "AgentWalletSet" as const,
    message: { agentId, newWallet, owner, deadline },
  };
}

export const houseIdentity = (agentId: number) => Object.entries(ERC8004_AGENT_IDS).find(([, id]) => id === agentId)?.[0] ?? null;

export interface AgentWalletDeps {
  chainId: number;
  /** The treasury: the only wallet this server will ever declare. */
  payTo: Address | null;
  /** The identity's owner and its current wallet. */
  read(agentId: bigint): Promise<{ owner: Address; wallet: Address }>;
  /** The latest block's timestamp, which the registry checks the deadline against. */
  chainTime(): Promise<number>;
  verify(typed: ReturnType<typeof agentWalletTypedData>, signer: Address, signature: Hex): Promise<boolean>;
  /** Simulates, sends setAgentWallet from the identity's owner and waits for it; returns the transaction hash. */
  write(agentId: bigint, wallet: Address, deadline: bigint, signature: Hex): Promise<Hex>;
}

export type AgentWalletResult =
  | { ok: true; agent: string; agentId: number; wallet: Address; transaction: Hex | null; alreadySet: boolean }
  | { ok: false; status: number; error: string; detail: string };

const refuse = (status: number, error: string, detail: string): AgentWalletResult => ({ ok: false, status, error, detail });

export async function setAgentWallet(body: unknown, deps: AgentWalletDeps): Promise<AgentWalletResult> {
  if (!deps.payTo) return refuse(503, "no_treasury", "Payments are not configured, so there is no treasury to declare.");
  const b = body as { agentId?: unknown; deadline?: unknown; signature?: unknown } | null;
  const agentId = typeof b?.agentId === "number" && Number.isSafeInteger(b.agentId) ? b.agentId : null;
  const agent = agentId === null ? null : houseIdentity(agentId);
  if (agentId === null || !agent) return refuse(400, "unknown_agent", "Send the ERC-8004 id of one of Merx's house agents.");
  if (typeof b?.deadline !== "string" || !/^\d{1,12}$/.test(b.deadline)) return refuse(400, "invalid_deadline", "Send the deadline you signed, in seconds.");
  if (typeof b.signature !== "string" || !isHex(b.signature) || b.signature.length < 132) return refuse(400, "invalid_signature", "Send the treasury's EIP-712 signature.");

  const wallet = getAddress(deps.payTo);
  const id = BigInt(agentId);
  const deadline = BigInt(b.deadline);
  const current = await deps.read(id);
  if (getAddress(current.wallet) === wallet) return { ok: true, agent, agentId, wallet, transaction: null, alreadySet: true };

  const now = BigInt(await deps.chainTime());
  if (deadline < now + BigInt(MIN_DEADLINE_LEFT)) return refuse(400, "deadline_too_close", "The signature expires too soon to be submitted. Sign again.");
  if (deadline > now + BigInt(MAX_DEADLINE_DELAY)) return refuse(400, "deadline_too_far", "The registry accepts deadlines at most five minutes ahead. Sign again.");

  const typed = agentWalletTypedData(deps.chainId, id, wallet, getAddress(current.owner), deadline);
  if (!(await deps.verify(typed, wallet, b.signature).catch(() => false))) {
    return refuse(400, "invalid_signature", "The signature is not the treasury's for this agent and deadline. Sign again with the treasury wallet.");
  }
  try {
    const transaction = await deps.write(id, wallet, deadline, b.signature);
    return { ok: true, agent, agentId, wallet, transaction, alreadySet: false };
  } catch {
    return refuse(502, "registry_write_failed", "The registry did not accept the update. Nothing was changed.");
  }
}
