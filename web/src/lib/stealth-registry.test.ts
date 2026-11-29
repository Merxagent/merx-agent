import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyTypedData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { registryEntryTypedData } from "../../sdk/src/private.ts";
import { parseStealthMetaAddress, stealthKeysFromSignature, stealthMetaAddress, STEALTH_KEY_MESSAGE } from "../../sdk/src/stealth.ts";
import { TrialLimiter } from "./live/trial.ts";
import { publishMetaAddress, type RegistryDeps } from "./stealth-registry.ts";

const wallet = privateKeyToAccount(generatePrivateKey());
const META = stealthMetaAddress(stealthKeysFromSignature(await wallet.signMessage({ message: STEALTH_KEY_MESSAGE })));
const meta = parseStealthMetaAddress(META)!;
const CHAIN = 4663;

function deps(over: Partial<RegistryDeps> = {}) {
  const writes: Hex[] = [];
  const d: RegistryDeps = {
    chainId: CHAIN,
    read: async () => ({ metaAddress: null, nonce: BigInt(4) }),
    verify: (address, typed, signature) => verifyTypedData({ address, ...typed, signature }),
    write: async (_r, signature) => {
      writes.push(signature);
      return `0x${"aa".repeat(32)}`;
    },
    limiter: new TrialLimiter(3, 100),
    ...over,
  };
  return { d, writes };
}

describe("publishing a meta-address in the ERC-6538 registry", () => {
  it("publishes what the wallet signed, at the registry's current nonce", async () => {
    const signature = await wallet.signTypedData(registryEntryTypedData(meta, BigInt(4), CHAIN));
    const { d, writes } = deps();
    const r = await publishMetaAddress({ registrant: wallet.address, metaAddress: META, signature }, d);
    assert.equal(r.ok, true);
    assert.deepEqual(writes, [signature]);
  });

  it("refuses a signature from another wallet, for another meta-address, or at an old nonce", async () => {
    const other = privateKeyToAccount(generatePrivateKey());
    const byOther = await other.signTypedData(registryEntryTypedData(meta, BigInt(4), CHAIN));
    const oldNonce = await wallet.signTypedData(registryEntryTypedData(meta, BigInt(3), CHAIN));
    const { d, writes } = deps();
    for (const signature of [byOther, oldNonce]) {
      const r = await publishMetaAddress({ registrant: wallet.address, metaAddress: META, signature }, d);
      assert.equal(r.ok ? "" : r.error, "invalid_signature");
    }
    const otherMeta = stealthMetaAddress(stealthKeysFromSignature(await other.signMessage({ message: STEALTH_KEY_MESSAGE })));
    const signed = await wallet.signTypedData(registryEntryTypedData(meta, BigInt(4), CHAIN));
    const swapped = await publishMetaAddress({ registrant: wallet.address, metaAddress: otherMeta, signature: signed }, d);
    assert.equal(swapped.ok ? "" : swapped.error, "invalid_signature");
    assert.equal(writes.length, 0);
  });

  it("sends nothing when the registry already holds the same meta-address", async () => {
    const signature = await wallet.signTypedData(registryEntryTypedData(meta, BigInt(4), CHAIN));
    const { d, writes } = deps({ read: async () => ({ metaAddress: META.toLowerCase(), nonce: BigInt(4) }) });
    const r = await publishMetaAddress({ registrant: wallet.address, metaAddress: META, signature }, d);
    assert.deepEqual(r.ok && [r.alreadyPublished, r.transaction], [true, null]);
    assert.equal(writes.length, 0);
  });

  it("rejects malformed requests and gives the daily slot back when the write fails", async () => {
    const { d } = deps();
    assert.equal((await publishMetaAddress({ registrant: "0x12", metaAddress: META, signature: "0x" }, d)).ok, false);
    assert.equal((await publishMetaAddress({ registrant: wallet.address, metaAddress: "st:eth:0x00", signature: "0x" }, d)).ok, false);
    const limiter = new TrialLimiter(1, 100);
    const signature = await wallet.signTypedData(registryEntryTypedData(meta, BigInt(4), CHAIN));
    const failing = deps({ limiter, write: async () => { throw new Error("reverted"); } }).d;
    const r = await publishMetaAddress({ registrant: wallet.address, metaAddress: META, signature }, failing);
    assert.equal(r.ok ? "" : r.error, "registry_write_failed");
    assert.equal(limiter.remaining(wallet.address.toLowerCase()), 1);
  });
});
