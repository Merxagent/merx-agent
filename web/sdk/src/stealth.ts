// Stealth addresses (ERC-5564, scheme 1: secp256k1 with view tags). A seller publishes one stealth meta-address;
// every payment goes to a fresh one-time address that only the seller can find and spend from, so the public chain
// does not show which payments belong to the same seller.

import { secp256k1 } from "@noble/curves/secp256k1";
import { bytesToHex, concatHex, getAddress, hexToBytes, keccak256, type Address, type Hex } from "viem";
import { publicKeyToAddress } from "viem/accounts";

export const STEALTH_SCHEME_ID = 1;
const META_PREFIX = "st:eth:";
const N = secp256k1.CURVE.n;
const Point = secp256k1.ProjectivePoint;

/** The message a seller signs to derive their stealth keys. The same wallet always gets the same keys. */
export const STEALTH_KEY_MESSAGE =
  "Merx Agent private sales\n\nSigning this creates the keys that receive and unlock your private sales. It does not send funds or approve spending. Only sign it on merxagent.com.";

export interface StealthKeys {
  spendingKey: Hex;
  viewingKey: Hex;
}

export interface StealthMeta {
  spendingPublicKey: Hex;
  viewingPublicKey: Hex;
}

export interface StealthAnnouncement {
  stealthAddress: Address;
  ephemeralPublicKey: Hex;
  viewTag: number;
}

const toScalar = (hash: Hex) => {
  const n = BigInt(hash) % N;
  if (n === BigInt(0)) throw new Error("Derived key is zero");
  return n;
};
const scalarHex = (n: bigint): Hex => `0x${n.toString(16).padStart(64, "0")}`;
const compressed = (privateKey: Hex): Hex => bytesToHex(secp256k1.getPublicKey(hexToBytes(privateKey), true));

/** Spending and viewing keys from a 65-byte wallet signature of STEALTH_KEY_MESSAGE. */
export function stealthKeysFromSignature(signature: Hex): StealthKeys {
  const bytes = hexToBytes(signature);
  if (bytes.length !== 65) throw new Error("Expected a 65-byte signature");
  return {
    spendingKey: scalarHex(toScalar(keccak256(bytes.slice(0, 32)))),
    viewingKey: scalarHex(toScalar(keccak256(bytes.slice(32, 64)))),
  };
}

export function stealthMetaAddress(keys: StealthKeys): string {
  return `${META_PREFIX}${concatHex([compressed(keys.spendingKey), compressed(keys.viewingKey)])}`;
}

/** Parses "st:eth:0x<33-byte spending key><33-byte viewing key>". Returns null when it is not one. */
export function parseStealthMetaAddress(value: string): StealthMeta | null {
  const raw = value.startsWith(META_PREFIX) ? value.slice(META_PREFIX.length) : value;
  if (!/^0x[0-9a-fA-F]{132}$/.test(raw)) return null;
  const spendingPublicKey = `0x${raw.slice(2, 68)}` as Hex;
  const viewingPublicKey = `0x${raw.slice(68)}` as Hex;
  try {
    Point.fromHex(spendingPublicKey.slice(2));
    Point.fromHex(viewingPublicKey.slice(2));
  } catch {
    return null;
  }
  return { spendingPublicKey: spendingPublicKey.toLowerCase() as Hex, viewingPublicKey: viewingPublicKey.toLowerCase() as Hex };
}

/** keccak256 of the shared secret point, compressed. Its first byte is the view tag. */
function hashedSecret(sharedPoint: Uint8Array): Hex {
  return keccak256(sharedPoint);
}

/**
 * A one-time address for the meta-address. `ephemeralKey` is random unless given; pass a deterministic one only when
 * the same payment address must be recomputed later (a quote and its paid retry).
 */
export function generateStealthAddress(meta: StealthMeta, ephemeralKey?: Hex): StealthAnnouncement {
  const ephemeral = ephemeralKey ? hexToBytes(ephemeralKey) : secp256k1.utils.randomPrivateKey();
  const shared = secp256k1.getSharedSecret(ephemeral, hexToBytes(meta.viewingPublicKey), true);
  const sh = hashedSecret(shared);
  const stealthPoint = Point.fromHex(meta.spendingPublicKey.slice(2)).add(Point.BASE.multiply(toScalar(sh)));
  return {
    stealthAddress: publicKeyToAddress(bytesToHex(stealthPoint.toRawBytes(false))),
    ephemeralPublicKey: bytesToHex(secp256k1.getPublicKey(ephemeral, true)),
    viewTag: hexToBytes(sh)[0],
  };
}

/** Whether an announcement belongs to these keys. The view tag rejects 255 of 256 foreign announcements cheaply. */
export function checkStealthAddress(announcement: StealthAnnouncement, viewingKey: Hex, spendingPublicKey: Hex): boolean {
  const shared = secp256k1.getSharedSecret(hexToBytes(viewingKey), hexToBytes(announcement.ephemeralPublicKey), true);
  const sh = hashedSecret(shared);
  if (hexToBytes(sh)[0] !== announcement.viewTag) return false;
  const stealthPoint = Point.fromHex(spendingPublicKey.slice(2)).add(Point.BASE.multiply(toScalar(sh)));
  return publicKeyToAddress(bytesToHex(stealthPoint.toRawBytes(false))) === getAddress(announcement.stealthAddress);
}

/** The private key that controls one stealth address. */
export function stealthPrivateKey(announcement: Pick<StealthAnnouncement, "ephemeralPublicKey">, keys: StealthKeys): Hex {
  const shared = secp256k1.getSharedSecret(hexToBytes(keys.viewingKey), hexToBytes(announcement.ephemeralPublicKey), true);
  return scalarHex((BigInt(keys.spendingKey) + toScalar(hashedSecret(shared))) % N);
}

/** Public spending key, needed to check announcements without exposing the spending key itself. */
export const spendingPublicKey = (keys: StealthKeys): Hex => compressed(keys.spendingKey);
