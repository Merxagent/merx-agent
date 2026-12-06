// Payments from smart contract wallets (EIP-1271), such as an ERC-6551 token-bound account owned by an NFT. The fake
// wallet below behaves like the reference ERC-6551 account: a signature is valid when the NFT owner's key signed the
// digest. On Robinhood Chain, USDG was checked to accept EIP-1271 for a `from` with code, in both forms of
// transferWithAuthorization (eth_call with a state override, 2026-12-06).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, recoverAddress, serializeErc6492Signature, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { authorizationHash, createPaymentPayload } from "../src/eip3009.ts";
import { MerxFacilitator, verifyExactPayment } from "../src/facilitator.ts";
import { ROBINHOOD } from "../src/networks.ts";
import { createPermit2Payload, MERX_TOKEN, verifyPermit2Payment } from "../src/permit2.ts";
import { buildRequirements } from "../src/server.ts";
import { checkSignature, contractWalletSigner } from "../src/signature.ts";
import type { Address, PaymentPayload, PaymentRequirements } from "../src/types.ts";
import { fakeClient, HASH_A, newChain, spend, type FakeChainState } from "./fakes.ts";

const PAY_TO: Address = "0x1111111111111111111111111111111111111111";
const TBA: Address = "0x6551655165516551655165516551655165516551";
const requirements = buildRequirements({ price: "0.002", payTo: PAY_TO, network: ROBINHOOD });

/** A chain where TBA is a deployed token-bound account owned by `owner`, holding 1 USDG. */
function tbaChain(owner: Address): FakeChainState {
  const chain = newChain();
  chain.balances.set(TBA.toLowerCase(), BigInt(1_000_000));
  chain.wallets = new Map([[TBA.toLowerCase(), async (hash: Hex, signature: Hex) => {
    try {
      return getAddress(await recoverAddress({ hash, signature })) === getAddress(owner);
    } catch {
      return false;
    }
  }]]);
  return chain;
}

function relayerFor(chain: FakeChainState, payload: PaymentPayload) {
  const sent: { args: readonly unknown[] }[] = [];
  const relayer = {
    account: { address: "0x9999999999999999999999999999999999999999" as Address },
    writeContract: async (request: { args: readonly unknown[] }) => {
      sent.push(request);
      spend(chain, payload, HASH_A);
      return HASH_A;
    },
  };
  return { relayer, sent };
}

describe("payments from contract wallets (EIP-1271)", () => {
  it("pays from the wallet's own address, signed by its owner", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(contractWalletSigner(TBA, owner), requirements);
    assert.equal(payload.payload.authorization.from, getAddress(TBA));
    const r = await verifyExactPayment(payload, requirements, { client: fakeClient(tbaChain(owner.address)) as never, simulateFrom: PAY_TO });
    assert.deepEqual(r, { isValid: true, payer: getAddress(TBA) });
  });

  it("settles a contract wallet's signature as bytes, unchanged, and a key's as v, r, s", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const fromWallet = await createPaymentPayload(contractWalletSigner(TBA, owner), requirements);
    const walletChain = tbaChain(owner.address);
    const w = relayerFor(walletChain, fromWallet);
    const settled = await new MerxFacilitator({ client: fakeClient(walletChain) as never, relayer: w.relayer as never }).settle(fromWallet, requirements);
    assert.equal(settled.success, true);
    assert.equal(settled.payer, getAddress(TBA));
    assert.equal(w.sent[0].args.length, 7);
    assert.equal(w.sent[0].args[6], fromWallet.payload.signature);

    const buyer = privateKeyToAccount(generatePrivateKey());
    const fromKey = await createPaymentPayload(buyer, requirements);
    const keyChain = newChain();
    keyChain.balances.set(buyer.address.toLowerCase(), BigInt(1_000_000));
    const k = relayerFor(keyChain, fromKey);
    assert.equal((await new MerxFacilitator({ client: fakeClient(keyChain) as never, relayer: k.relayer as never }).settle(fromKey, requirements)).success, true);
    assert.equal(k.sent[0].args.length, 9);
  });

  it("refuses a signature the wallet does not accept", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const stranger = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(contractWalletSigner(TBA, stranger), requirements);
    const r = await verifyExactPayment(payload, requirements, { client: fakeClient(tbaChain(owner.address)) as never, simulateFrom: PAY_TO });
    assert.deepEqual(r, { isValid: false, invalidReason: "invalid_exact_evm_payload_signature", payer: getAddress(TBA) });
  });

  it("refuses someone else's key signing for an address without code", async () => {
    const victim: Address = "0x2222222222222222222222222222222222222222";
    const stranger = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload({ address: victim, signTypedData: (args) => stranger.signTypedData(args) }, requirements);
    const chain = newChain();
    chain.balances.set(victim.toLowerCase(), BigInt(1_000_000));
    const r = await verifyExactPayment(payload, requirements, { client: fakeClient(chain) as never, simulateFrom: PAY_TO });
    assert.equal(r.invalidReason, "invalid_exact_evm_payload_signature");
  });

  it("refuses a wallet that is not deployed yet (ERC-6492), and says why", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(contractWalletSigner(TBA, owner), requirements);
    const wrapped = serializeErc6492Signature({ address: "0x000000006551c19487814612e58FE06813775758", data: "0x1234", signature: payload.payload.signature });
    const chain = tbaChain(owner.address);
    chain.wallets = new Map();
    const r = await verifyExactPayment({ ...payload, payload: { ...payload.payload, signature: wrapped } }, requirements, { client: fakeClient(chain) as never, simulateFrom: PAY_TO });
    assert.equal(r.invalidReason, "invalid_exact_evm_payload_undeployed_smart_wallet");
  });

  it("checks key signatures without asking the chain", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const payload = await createPaymentPayload(buyer, requirements);
    const noReads = { readContract: async () => assert.fail("a key signature needs no RPC call") };
    assert.equal(await checkSignature(noReads as never, buyer.address, authorizationHash(payload), payload.payload.signature), "eoa");
  });

  it("verifies a Permit2 payment from a contract wallet", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const stranger = privateKeyToAccount(generatePrivateKey());
    const req: PaymentRequirements = { scheme: "exact", network: "eip155:4663", amount: "1000", asset: MERX_TOKEN, payTo: PAY_TO, maxTimeoutSeconds: 600, extra: { assetTransferMethod: "permit2" } };
    const client = (signer: Address) => ({
      async readContract(args: { functionName: string; args: readonly unknown[] }) {
        if (args.functionName === "balanceOf" || args.functionName === "allowance") return BigInt(10) ** BigInt(21);
        if (args.functionName === "nonceBitmap") return BigInt(0);
        if (args.functionName === "isValidSignature") {
          const ok = getAddress(await recoverAddress({ hash: args.args[0] as Hex, signature: args.args[1] as Hex })) === getAddress(signer);
          return ok ? "0x1626ba7e" : "0xffffffff";
        }
        throw new Error(args.functionName);
      },
      async simulateContract() {
        return { request: {} };
      },
    });
    const good = await createPermit2Payload(contractWalletSigner(TBA, owner) as never, req);
    assert.deepEqual(await verifyPermit2Payment(good, req, { client: client(owner.address) as never, simulateFrom: PAY_TO }), { isValid: true, payer: getAddress(TBA) });
    const bad = await createPermit2Payload(contractWalletSigner(TBA, stranger) as never, req);
    assert.equal((await verifyPermit2Payment(bad, req, { client: client(owner.address) as never, simulateFrom: PAY_TO })).invalidReason, "invalid_exact_evm_payload_signature");
  });
});
