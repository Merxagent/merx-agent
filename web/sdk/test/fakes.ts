// In-memory stand-ins for chain RPC and facilitators, so payment logic can be tested deterministically.

import type { Hex, PaymentPayload, PaymentRequirements, SettleResponse, VerifyResponse } from "../src/types.ts";
import { AUTHORIZATION_USED_TOPIC, type Facilitator } from "../src/facilitator.ts";

export interface FakeChainState {
  balances: Map<string, bigint>;
  usedNonces: Set<string>;
  /** Make simulateContract revert. */
  simulateReverts?: boolean;
  /** Make every read throw (RPC outage). */
  down?: boolean;
  receipts: Map<string, { status: "success" | "reverted"; logs: { topics: string[] }[] }>;
  /** Contract wallets (EIP-1271): address to the check its isValidSignature runs. Any other address has no code. */
  wallets?: Map<string, (hash: Hex, signature: Hex) => Promise<boolean>>;
}

export function newChain(): FakeChainState {
  return { balances: new Map(), usedNonces: new Set(), receipts: new Map() };
}

const key = (from: string, nonce: string) => `${from.toLowerCase()}:${nonce.toLowerCase()}`;

/** Marks an authorization spent and records a matching receipt, like a real settlement would. */
export function spend(chain: FakeChainState, payload: PaymentPayload, hash: Hex) {
  const a = payload.payload.authorization;
  chain.usedNonces.add(key(a.from, a.nonce));
  chain.receipts.set(hash, {
    status: "success",
    logs: [{ topics: [AUTHORIZATION_USED_TOPIC, `0x${a.from.slice(2).toLowerCase().padStart(64, "0")}`, a.nonce.toLowerCase()] }],
  });
}

// Only the members the facilitator uses; cast at the call site.
export function fakeClient(chain: FakeChainState) {
  return {
    async readContract(args: { functionName: string; args: readonly unknown[] }) {
      if (chain.down) throw new Error("rpc down");
      if (args.functionName === "balanceOf") return chain.balances.get(String(args.args[0]).toLowerCase()) ?? BigInt(0);
      if (args.functionName === "authorizationState") return chain.usedNonces.has(key(String(args.args[0]), String(args.args[1])));
      if (args.functionName === "isValidSignature") {
        const wallet = chain.wallets?.get(String((args as { address?: string }).address).toLowerCase());
        // An address without code answers an empty result, which does not decode.
        if (!wallet) throw new Error("returned no data (\"0x\")");
        return (await wallet(args.args[0] as Hex, args.args[1] as Hex)) ? "0x1626ba7e" : "0xffffffff";
      }
      throw new Error(`unexpected read ${args.functionName}`);
    },
    async simulateContract(args: { args: readonly unknown[]; account: unknown }) {
      if (chain.down) throw new Error("rpc down");
      if (chain.simulateReverts) throw new Error("execution reverted");
      if (chain.usedNonces.has(key(String(args.args[0]), String(args.args[5])))) throw new Error("authorization is used");
      return { request: { args: args.args, account: args.account } };
    },
    async getBlockNumber() {
      return BigInt(1_000_000);
    },
    async getLogs() {
      return [] as { transactionHash: Hex }[];
    },
    async waitForTransactionReceipt({ hash }: { hash: Hex }) {
      const r = chain.receipts.get(hash);
      if (!r) throw new Error("receipt not found");
      return r;
    },
  };
}

export class ScriptedProvider implements Facilitator {
  calls = 0;
  private readonly behave: (payload: PaymentPayload, req: PaymentRequirements) => Promise<SettleResponse>;
  constructor(behave: (payload: PaymentPayload, req: PaymentRequirements) => Promise<SettleResponse>) {
    this.behave = behave;
  }
  async verify(): Promise<VerifyResponse> {
    return { isValid: true };
  }
  async settle(payload: PaymentPayload, req: PaymentRequirements) {
    this.calls++;
    return this.behave(payload, req);
  }
}

export const HASH_A = `0x${"a".repeat(64)}` as Hex;
export const HASH_B = `0x${"b".repeat(64)}` as Hex;
