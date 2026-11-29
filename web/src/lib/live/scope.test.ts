import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BaseError, ContractFunctionExecutionError, ContractFunctionRevertedError, encodeAbiParameters, maxUint256, pad, toEventSelector, toFunctionSelector, type Hex } from "viem";
import { explainTransaction, inspectToken, onlyReverts } from "./scope.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
const A = "0x1111111111111111111111111111111111111111" as const;
const B = "0x2222222222222222222222222222222222222222" as const;
const HASH = `0x${"12".repeat(32)}` as Hex;
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const APPROVAL = toEventSelector("Approval(address,address,uint256)");
const AUTH_USED = toEventSelector("AuthorizationUsed(address,bytes32)");
const uint = (v: bigint) => encodeAbiParameters([{ type: "uint256" }], [v]);

const reverted = () => new ContractFunctionExecutionError(new ContractFunctionRevertedError({ abi: [], functionName: "x" }) as unknown as BaseError, { abi: [], functionName: "x" });

function client(over: Record<string, unknown> = {}) {
  return {
    getTransaction: async () => ({ from: A, to: USDG, value: 0n, input: toFunctionSelector("function transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)") + "00" }),
    getTransactionReceipt: async () => ({
      status: "success",
      blockNumber: 7n,
      gasUsed: 50_000n,
      effectiveGasPrice: 10_000_000n,
      logs: [
        { address: USDG, topics: [AUTH_USED, pad(A), pad("0x01")], data: "0x" },
        { address: USDG, topics: [TRANSFER, pad(A), pad(B)], data: uint(2000n) },
        { address: USDG, topics: [APPROVAL, pad(A), pad(B)], data: uint(maxUint256) },
      ],
    }),
    getBlock: async () => ({ timestamp: 1_791_000_000n }),
    getCode: async () => "0x6080",
    getStorageAt: async () => `0x${"0".repeat(64)}`,
    readContract: async ({ functionName }: { functionName: string }) => {
      const values: Record<string, unknown> = { symbol: "USDG", decimals: 6, name: "Global Dollar", totalSupply: 5_000_000n, balanceOf: 2_500_000n };
      if (functionName in values) return values[functionName];
      throw reverted();
    },
    ...over,
  } as never;
}

describe("scope", () => {
  it("explains an x402 payment in plain sentences and flags unlimited approvals", async () => {
    const r = await explainTransaction(client(), HASH, "eip155:4663");
    assert.equal(r.kind, "contract_call");
    assert.equal(r.method.name, "transferWithAuthorization");
    assert.equal(r.authorizations, 1);
    assert.deepEqual(r.tokenTransfers, [{ token: USDG, symbol: "USDG", from: A, to: B, amount: "0.002" }]);
    assert.equal(r.approvals[0].unlimited, true);
    assert.match(r.summary[0], /paid 0\.002 USDG to 0x2222…2222 through a signed EIP-3009 authorization/);
    assert.equal(r.fee, "0.0000005");
    assert.equal(r.risks.length, 1);
  });

  it("inspects a token, its holder share and missing features", async () => {
    const r = await inspectToken(client(), USDG, A, "eip155:4663");
    assert.equal(r.standard, "ERC-20");
    assert.equal(r.totalSupply, "5");
    assert.deepEqual(r.holder, { address: A, balance: "2.5", percentOfSupply: 50 });
    assert.deepEqual(r.features, { permit: false, transferWithAuthorization: false, pausable: false, paused: null });
    assert.equal(r.control.proxy, null);
  });

  it("fails instead of answering wrongly when the RPC is unavailable", async () => {
    const busy = client({ readContract: async () => Promise.reject(new Error("the network is busy")) });
    await assert.rejects(inspectToken(busy, USDG, null, "eip155:4663"), /busy/);
    assert.equal(onlyReverts("x")(reverted()), "x");
    assert.throws(() => onlyReverts("x")(new Error("timeout")), /timeout/);
  });
});
