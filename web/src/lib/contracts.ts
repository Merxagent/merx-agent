// Merx Agent's own contracts on Robinhood Chain (source in contracts/, verified on Sourcify) and the shared ERC-5564
// Announcer. Addresses can be overridden by environment for a redeploy.

import { getAddress, isAddress, parseAbi, type Address } from "viem";

const fromEnv = (name: string, fallback: string): Address => {
  const v = process.env[name]?.trim();
  return getAddress(v && isAddress(v) ? v : fallback);
};

/** Public record of listings and settled calls. */
export const MERX_REGISTRY = fromEnv("MERX_REGISTRY_ADDRESS", "0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8");
/** Splits each payment for a Merx-hosted agent between the seller and the Merx treasury, in one transaction. */
export const MERX_SPLITTER = fromEnv("MERX_SPLITTER_ADDRESS", "0xa9366ad719019da051915a0aa5cf0009752b4380");
/** The ERC-5564 Announcer singleton, already deployed on Robinhood Chain. */
export const ERC5564_ANNOUNCER: Address = "0x55649E01B5Df198D18D95b5cc5051630cfD45564";

export const REGISTRY_ABI = parseAbi([
  "function recordListing(bytes32 listingId, address listingOwner, uint256 priceUnits, string endpoint)",
  "function recordRemoval(bytes32 listingId)",
  "function recordCalls(bytes32[] skills, address[] payers, address[] payTos, uint256[] amounts, bytes32[] paymentTxs)",
]);

export const SPLITTER_ABI = parseAbi([
  "function settle(address from, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s, address seller, uint256 fee)",
  "event Split(address indexed payer, address indexed seller, bytes32 indexed nonce, uint256 sellerAmount, uint256 fee)",
]);

export const ANNOUNCER_ABI = parseAbi(["function announce(uint256 schemeId, address stealthAddress, bytes ephemeralPubKey, bytes metadata)"]);
