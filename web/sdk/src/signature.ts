// Signatures from any wallet: an ordinary key (ECDSA) or a smart contract wallet (EIP-1271), such as an ERC-6551
// token-bound account or a smart account. USDG and Permit2 both check EIP-1271 on-chain for a `from` that has
// code, so a payment signed by a deployed contract wallet settles like any other.

import { getAddress, isErc6492Signature, parseAbi, recoverAddress, type Account, type Chain, type LocalAccount, type PublicClient, type Transport, type WalletClient } from "viem";
import type { TypedDataSigner } from "./eip3009.ts";
import type { Address, Hex } from "./types.ts";

/** The value isValidSignature returns for a valid signature (its own selector). */
export const ERC1271_MAGIC_VALUE = "0x1626ba7e";

export const ERC1271_ABI = parseAbi(["function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)"]);

/** How a signature was valid: an ordinary key, or a contract wallet's isValidSignature. */
export type SignerKind = "eoa" | "contract";

/** True when the signature is ERC-6492 wrapped: it comes from a contract wallet that is not deployed yet. */
export const isCounterfactualSignature = (signature: Hex): boolean => {
  try {
    return isErc6492Signature(signature);
  } catch {
    return false;
  }
};

/** True when `signature` is an ordinary ECDSA signature of `hash` by `signer`. No network call. */
export async function isKeySignature(signer: Address, hash: Hex, signature: Hex): Promise<boolean> {
  try {
    return getAddress(await recoverAddress({ hash, signature })) === getAddress(signer);
  } catch {
    return false;
  }
}

/**
 * Checks `signature` over `hash` for `signer`: first as an ordinary key signature, then, when that fails, through the
 * signer's EIP-1271 isValidSignature. Returns how it was valid, or null when it is not.
 */
export async function checkSignature(client: Pick<PublicClient, "readContract">, signer: Address, hash: Hex, signature: Hex): Promise<SignerKind | null> {
  if (await isKeySignature(signer, hash, signature)) return "eoa";
  if (isCounterfactualSignature(signature)) return null;
  try {
    const result = await client.readContract({ address: getAddress(signer), abi: ERC1271_ABI, functionName: "isValidSignature", args: [hash, signature] });
    return typeof result === "string" && result.toLowerCase() === ERC1271_MAGIC_VALUE ? "contract" : null;
  } catch {
    // No code at the address, a revert, or an answer that is not bytes4: not a valid contract signature.
    return null;
  }
}

/**
 * A payment signer for a contract wallet whose isValidSignature accepts its owner's signature of the same EIP-712
 * digest: ERC-6551 token-bound accounts (the reference account and Tokenbound V3) and most simple smart accounts.
 * Payments come from `wallet` and the owner's key signs them; the wallet must be deployed. Wallets that wrap the
 * digest first (such as Coinbase Smart Wallet) need their own SDK's signTypedData, passed as `{ address, signTypedData }`.
 */
export function contractWalletSigner(wallet: Address, owner: LocalAccount | WalletClient<Transport, Chain | undefined, Account>): TypedDataSigner {
  return {
    address: getAddress(wallet),
    signTypedData: (args) => {
      if (owner.type === "local") return (owner as LocalAccount).signTypedData(args);
      const client = owner as WalletClient<Transport, Chain | undefined, Account>;
      return client.signTypedData({ account: client.account, ...args });
    },
  };
}
