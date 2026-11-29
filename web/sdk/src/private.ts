// Private payouts for sellers on their own servers, and the standard on-chain registry of stealth meta-addresses.
//
// A seller with a private payee gets a fresh one-time address per quote, derived from their meta-address, a secret
// only their server knows and a nonce carried in the quote, so the paid retry lands on the same address without any
// stored state. Settle those payments through Merx Agent's facilitator: its shared relayer submits them and announces
// each address through the ERC-5564 Announcer, so the seller's own wallet never appears in the transactions.

import { concatHex, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { generateStealthAddress, parseStealthMetaAddress, STEALTH_SCHEME_ID, type StealthAnnouncement, type StealthMeta } from "./stealth.ts";

/** ERC-5564 Announcer, at the same address on every chain that has it, Robinhood Chain included. */
export const ERC5564_ANNOUNCER: Address = "0x55649E01B5Df198D18D95b5cc5051630cfD45564";
/** ERC-6538 stealth meta-address registry, at the same address on every chain that has it, Robinhood Chain included. */
export const ERC6538_REGISTRY: Address = "0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538";

export const ERC6538_ABI = [
  {
    type: "function",
    name: "stealthMetaAddressOf",
    stateMutability: "view",
    inputs: [
      { name: "registrant", type: "address" },
      { name: "schemeId", type: "uint256" },
    ],
    outputs: [{ type: "bytes" }],
  },
  { type: "function", name: "nonceOf", stateMutability: "view", inputs: [{ name: "registrant", type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "registerKeysOnBehalf",
    stateMutability: "nonpayable",
    inputs: [
      { name: "registrant", type: "address" },
      { name: "schemeId", type: "uint256" },
      { name: "signature", type: "bytes" },
      { name: "stealthMetaAddress", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "registerKeys",
    stateMutability: "nonpayable",
    inputs: [
      { name: "schemeId", type: "uint256" },
      { name: "stealthMetaAddress", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const N = BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");
const NONCE = /^0x[0-9a-f]{32}$/;
const SECRET = /^0x[0-9a-fA-F]{64}$/;

/** The 66 bytes a registry stores for a scheme-1 meta-address: spending key, then viewing key, both compressed. */
export const metaAddressBytes = (meta: StealthMeta): Hex => concatHex([meta.spendingPublicKey, meta.viewingPublicKey]);

export interface PrivateQuote extends StealthAnnouncement {
  nonce: Hex;
}

/**
 * The one-time address for a quote. The same meta-address, secret and nonce always give the same address; a missing
 * or malformed nonce starts a new quote with a random one.
 */
export function privateQuote(meta: StealthMeta, secret: Hex, nonce?: unknown): PrivateQuote {
  if (!SECRET.test(secret)) throw new Error("The private payee secret must be 32 bytes of hex");
  const n = typeof nonce === "string" && NONCE.test(nonce) ? (nonce as Hex) : toHex(crypto.getRandomValues(new Uint8Array(16)));
  let scalar = BigInt(keccak256(concatHex([secret, metaAddressBytes(meta), n]))) % N;
  if (scalar === BigInt(0)) scalar = BigInt(1);
  return { ...generateStealthAddress(meta, `0x${scalar.toString(16).padStart(64, "0")}`), nonce: n };
}

export interface PrivatePayee {
  kind: "private";
  meta: StealthMeta;
  secret: Hex;
}

/**
 * Pays a stealth meta-address instead of a wallet: use it as `payTo` in a PaidSkill. `secret` is 32 random bytes that
 * stay on your server (for example `openssl rand -hex 32`); losing it does not lose funds, it only stops old unpaid
 * quotes from being paid. Settle through https://merxagent.com/api/facilitator so the payments stay unlinked.
 */
export function privatePayee(options: { metaAddress: string; secret: string }): PrivatePayee {
  const meta = parseStealthMetaAddress(options.metaAddress);
  if (!meta) throw new Error("metaAddress must be a stealth meta-address (st:eth:0x…, 66 bytes)");
  const secret = (options.secret.startsWith("0x") ? options.secret : `0x${options.secret}`) as Hex;
  if (!SECRET.test(secret)) throw new Error("secret must be 32 bytes of hex");
  return { kind: "private", meta, secret };
}

export const isPrivatePayee = (payTo: unknown): payTo is PrivatePayee => typeof payTo === "object" && payTo !== null && (payTo as PrivatePayee).kind === "private";

/** What a quote carries so the buyer's paid retry, and the facilitator's announcement, use the same address. */
export function stealthExtra(quote: PrivateQuote) {
  return { scheme: STEALTH_SCHEME_ID, nonce: quote.nonce, ephemeralPublicKey: quote.ephemeralPublicKey, viewTag: quote.viewTag };
}

/** EIP-712 data a wallet signs so anyone (for example the Merx relayer) can publish its meta-address in the registry for it. */
export function registryEntryTypedData(meta: StealthMeta, nonce: bigint, chainId: number, registry: Address = ERC6538_REGISTRY) {
  return {
    domain: { name: "ERC6538Registry", version: "1.0", chainId, verifyingContract: getAddress(registry) },
    types: {
      Erc6538RegistryEntry: [
        { name: "schemeId", type: "uint256" },
        { name: "stealthMetaAddress", type: "bytes" },
        { name: "nonce", type: "uint256" },
      ],
    },
    primaryType: "Erc6538RegistryEntry" as const,
    message: { schemeId: BigInt(STEALTH_SCHEME_ID), stealthMetaAddress: metaAddressBytes(meta), nonce },
  };
}

type RegistryReader = { readContract(args: { address: Address; abi: typeof ERC6538_ABI; functionName: "stealthMetaAddressOf"; args: readonly [Address, bigint] }): Promise<unknown> };

/** The meta-address a wallet published in the ERC-6538 registry ("st:eth:0x…"), or null when it has none. */
export async function lookupMetaAddress(client: RegistryReader, registrant: Address, registry: Address = ERC6538_REGISTRY): Promise<string | null> {
  const raw = (await client.readContract({
    address: registry,
    abi: ERC6538_ABI,
    functionName: "stealthMetaAddressOf",
    args: [getAddress(registrant), BigInt(STEALTH_SCHEME_ID)],
  })) as Hex;
  const value = `st:eth:${raw}`;
  return parseStealthMetaAddress(value) ? value.toLowerCase() : null;
}
