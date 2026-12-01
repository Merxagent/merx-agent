import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, recoverTypedDataAddress, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { AGENT_WALLET_TYPES, agentWalletTypedData, setAgentWallet, type AgentWalletDeps } from "./agent-wallet.ts";

const treasury = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const RELAYER = "0xf91c06FaC6cbe5E5ce888aba9faEA134549ecbF4" as Address;
const NOW = 1_800_000_000;
const WARDEN = 26676;

function deps(over: Partial<AgentWalletDeps> & { wallet?: Address } = {}) {
  const writes: { agentId: bigint; wallet: Address; deadline: bigint }[] = [];
  const d: AgentWalletDeps = {
    chainId: 4663,
    payTo: treasury.address,
    read: async () => ({ owner: RELAYER, wallet: over.wallet ?? RELAYER }),
    chainTime: async () => NOW,
    verify: async (typed, signer, signature) => getAddress(await recoverTypedDataAddress({ ...typed, signature })) === getAddress(signer),
    write: async (agentId, wallet, deadline) => {
      writes.push({ agentId, wallet, deadline });
      return `0x${"ab".repeat(32)}` as Hex;
    },
    ...over,
  };
  return { d, writes };
}

const sign = (account = treasury, agentId = WARDEN, deadline = NOW + 240, wallet: Address = treasury.address) =>
  account.signTypedData(agentWalletTypedData(4663, BigInt(agentId), wallet, RELAYER, BigInt(deadline)));

describe("ERC-8004 payment wallets", () => {
  it("matches the registry's AgentWalletSet type and domain", () => {
    assert.deepEqual(AGENT_WALLET_TYPES.AgentWalletSet.map((f) => `${f.type} ${f.name}`), ["uint256 agentId", "address newWallet", "address owner", "uint256 deadline"]);
    const t = agentWalletTypedData(4663, BigInt(1), treasury.address, RELAYER, BigInt(2));
    assert.deepEqual([t.domain.name, t.domain.version, t.domain.chainId, t.domain.verifyingContract], ["ERC8004IdentityRegistry", "1", 4663, "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"]);
  });

  it("sets the treasury as a house agent's wallet with the treasury's signature", async () => {
    const { d, writes } = deps();
    const r = await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 240), signature: await sign() }, d);
    assert.deepEqual(r.ok && [r.agent, r.wallet, r.alreadySet], ["warden", treasury.address, false]);
    assert.deepEqual(writes, [{ agentId: BigInt(WARDEN), wallet: treasury.address, deadline: BigInt(NOW + 240) }]);
  });

  it("refuses anyone else's signature, another agent's, or one for another wallet, and sends nothing", async () => {
    const { d, writes } = deps();
    for (const signature of [await sign(stranger), await sign(treasury, 26677), await sign(treasury, WARDEN, NOW + 240, stranger.address), await sign(treasury, WARDEN, NOW + 250)]) {
      const r = await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 240), signature }, d);
      assert.equal(!r.ok && r.error, "invalid_signature");
    }
    assert.equal(writes.length, 0);
  });

  it("only touches Merx's own identities, within the registry's deadline window", async () => {
    const { d, writes } = deps();
    const s = await sign();
    assert.equal((await setAgentWallet({ agentId: 1, deadline: String(NOW + 240), signature: s }, d) as { error: string }).error, "unknown_agent");
    assert.equal((await setAgentWallet({ agentId: "26676", deadline: String(NOW + 240), signature: s }, d) as { error: string }).error, "unknown_agent");
    assert.equal((await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 10), signature: await sign(treasury, WARDEN, NOW + 10) }, d) as { error: string }).error, "deadline_too_close");
    assert.equal((await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 400), signature: await sign(treasury, WARDEN, NOW + 400) }, d) as { error: string }).error, "deadline_too_far");
    assert.equal((await setAgentWallet({ agentId: WARDEN, deadline: "soon", signature: s }, d) as { error: string }).error, "invalid_deadline");
    assert.equal((await setAgentWallet(null, d) as { error: string }).error, "unknown_agent");
    assert.equal(writes.length, 0);
  });

  it("does nothing when the treasury is already the wallet, or when no treasury is configured", async () => {
    const { d, writes } = deps({ wallet: treasury.address });
    const r = await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 240), signature: await sign() }, d);
    assert.deepEqual(r.ok && [r.alreadySet, r.transaction], [true, null]);
    assert.equal(writes.length, 0);
    const none = await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 240), signature: await sign() }, deps({ payTo: null }).d);
    assert.equal(!none.ok && none.status, 503);
  });

  it("reports a failed transaction without claiming success", async () => {
    const { d } = deps({ write: async () => Promise.reject(new Error("reverted")) });
    const r = await setAgentWallet({ agentId: WARDEN, deadline: String(NOW + 240), signature: await sign() }, d);
    assert.equal(!r.ok && r.error, "registry_write_failed");
  });
});
