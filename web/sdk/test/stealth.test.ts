import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import {
  checkStealthAddress,
  generateStealthAddress,
  parseStealthMetaAddress,
  spendingPublicKey,
  stealthKeysFromSignature,
  stealthMetaAddress,
  stealthPrivateKey,
  STEALTH_KEY_MESSAGE,
} from "../src/stealth.ts";

// Produced by ScopeLift's ERC-5564 reference implementation (@scopelift/stealth-address-sdk, scheme 1).
const VECTORS = [
  {
    keys: { spendingKey: `0x${"11".repeat(32)}`, viewingKey: `0x${"22".repeat(32)}` },
    ephemeral: `0x${"33".repeat(32)}`,
    meta: "st:eth:0x034f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa02466d7fcae563e5cb09a0d1870bb580344804617879a14949cf22285f1bae3f27",
    stealthAddress: "0xD8606eD2ecDB71fdcb8cCA8fA1925ff84238f2a9",
    ephemeralPublicKey: "0x023c72addb4fdf09af94f0c94d7fe92a386a7e70cf8a1d85916386bb2535c7b1b1",
    viewTag: 0x20,
    stealthKey: "0x32074def70f9689560d0eb1b86aa895b735ed5852c9ce187ff0dcd968e8a19d3",
  },
  {
    keys: { spendingKey: `0x${"a5".repeat(32)}`, viewingKey: `0x${"5a".repeat(32)}` },
    ephemeral: `0x${"0f".repeat(32)}`,
    meta: "st:eth:0x02e8c20537e368bbc1f15b99159088c265444bb3365cbea99c16f94bfddc23aeeb029c5530e4385ebc41cdaf8257edf9a2baaf8506a4099103211e6ed7382103ed67",
    stealthAddress: "0xCC2d2733D25e48Aea04eDF324e19e3AF8CC9E41F",
    ephemeralPublicKey: "0x021a7a569e91dbf60581509c7fc946d1003b60c7dee85299538db6353538d59574",
    viewTag: 0xf4,
    stealthKey: "0x99fa12fabad6da18a7ff83c12a524d2ba074cca83e40636cba26e716b0882c5a",
  },
] as const;

describe("stealth addresses (ERC-5564 scheme 1)", () => {
  it("matches the reference implementation", () => {
    for (const v of VECTORS) {
      assert.equal(stealthMetaAddress(v.keys), v.meta);
      const a = generateStealthAddress(parseStealthMetaAddress(v.meta)!, v.ephemeral);
      assert.equal(a.stealthAddress, v.stealthAddress);
      assert.equal(a.ephemeralPublicKey, v.ephemeralPublicKey);
      assert.equal(a.viewTag, v.viewTag);
      assert.equal(stealthPrivateKey(a, v.keys), v.stealthKey);
      assert.equal(privateKeyToAccount(v.stealthKey).address, v.stealthAddress);
    }
  });

  it("finds its own payments and ignores everyone else's", () => {
    const mine = VECTORS[0].keys;
    const other = VECTORS[1].keys;
    const meta = parseStealthMetaAddress(stealthMetaAddress(mine))!;
    for (let i = 0; i < 20; i++) {
      const a = generateStealthAddress(meta);
      assert.equal(checkStealthAddress(a, mine.viewingKey, spendingPublicKey(mine)), true);
      assert.equal(checkStealthAddress(a, other.viewingKey, spendingPublicKey(other)), false);
      assert.equal(privateKeyToAccount(stealthPrivateKey(a, mine)).address, a.stealthAddress);
    }
  });

  it("derives the same keys from the same wallet signature", async () => {
    const wallet = privateKeyToAccount(`0x${"42".repeat(32)}`);
    const signature = await wallet.signMessage({ message: STEALTH_KEY_MESSAGE });
    assert.deepEqual(stealthKeysFromSignature(signature), stealthKeysFromSignature(await wallet.signMessage({ message: STEALTH_KEY_MESSAGE })));
    assert.throws(() => stealthKeysFromSignature("0x1234"));
  });

  it("rejects malformed meta-addresses", () => {
    assert.equal(parseStealthMetaAddress("st:eth:0x1234"), null);
    assert.equal(parseStealthMetaAddress(`st:eth:0x${"00".repeat(66)}`), null);
    assert.equal(parseStealthMetaAddress("0x867f76205283c7445F77a0d6Ee24eDF0F323aF04"), null);
  });
});
