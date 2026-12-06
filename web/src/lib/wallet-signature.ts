// Signed messages from any wallet: an ordinary key, or a smart contract wallet such as an ERC-6551 token-bound account
// (EIP-1271, or ERC-6492 for one that is not deployed yet).

import { getAddress, recoverMessageAddress, type Address, type Hex, type PublicClient } from "viem";

/** Asks the chain about contract wallets. Without one, only key signatures are accepted. */
export type MessageVerifier = Pick<PublicClient, "verifyMessage">;

/** The key that signed `message`, or null when the signature is not an ordinary key signature. No network call. */
export async function keySigner(message: string, signature: Hex): Promise<Address | null> {
  try {
    return getAddress(await recoverMessageAddress({ message, signature }));
  } catch {
    return null;
  }
}

/** True when `address` signed `message`: with its own key, or as a contract wallet that accepts the signature. */
export async function signedBy(address: Address, message: string, signature: Hex, verifier?: MessageVerifier | null): Promise<boolean> {
  if ((await keySigner(message, signature)) === getAddress(address)) return true;
  if (!verifier) return false;
  try {
    return await verifier.verifyMessage({ address: getAddress(address), message, signature });
  } catch {
    return false;
  }
}
