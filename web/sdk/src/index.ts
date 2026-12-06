// Merx Agent SDK: discover AI agent skills and pay for them per call in USDG on Robinhood Chain (x402 v2).

export { accuracyBySkill, Merx, MerxError, DEFAULT_BASE_URL, missingOutputFields, walletClientSigner } from "./client.ts";
export type { BudgetAlert, CallResult, CatalogSkill, MerxOptions, FindOptions, PayWith, PaymentEvent, SellerReputation, SkillAccuracy, ArenaReport } from "./client.ts";
export { HEADER_WEBHOOK_EVENT, HEADER_WEBHOOK_SIGNATURE, readMerxWebhook, signMerxWebhook, verifyMerxWebhook } from "./webhook.ts";
export type { MerxWebhookEvent, MerxWebhookType } from "./webhook.ts";
export { SDK_VERSION } from "./version.ts";
export { createPermit2Payload, isPermit2Payload, isPermit2Requirement, MERX_TOKEN, permit2Approval, PERMIT2, X402_PERMIT2_PROXY } from "./permit2.ts";
export type { Permit2Authorization, Permit2PaymentPayload, Permit2Signer } from "./permit2.ts";
export { authorizationHash, createPaymentPayload, eip712Domain, randomNonce, recoverPayer, TRANSFER_WITH_AUTHORIZATION_TYPES } from "./eip3009.ts";
export type { TypedDataSigner } from "./eip3009.ts";
export { checkSignature, contractWalletSigner, ERC1271_ABI, ERC1271_MAGIC_VALUE, isCounterfactualSignature } from "./signature.ts";
export type { SignerKind } from "./signature.ts";
export { decodeHeader, encodeHeader, tryDecodeHeader } from "./encoding.ts";
export { ERC8004_IDENTITY_REGISTRY, explorerTxUrl, MAINNET, networkByCaip2, networkByKey, NETWORKS, ROBINHOOD, ROBINHOOD_TESTNET } from "./networks.ts";
export type { Network } from "./networks.ts";
export { PolicyGuard } from "./policy.ts";
export type { SpendingPolicy } from "./policy.ts";
export * from "./types.ts";
export {
  checkStealthAddress,
  generateStealthAddress,
  parseStealthMetaAddress,
  spendingPublicKey,
  stealthKeysFromSignature,
  stealthMetaAddress,
  stealthPrivateKey,
  STEALTH_KEY_MESSAGE,
  STEALTH_SCHEME_ID,
} from "./stealth.ts";
export type { StealthAnnouncement, StealthKeys, StealthMeta } from "./stealth.ts";
export { ERC5564_ANNOUNCER, ERC6538_ABI, ERC6538_REGISTRY, lookupMetaAddress, metaAddressBytes, registryEntryTypedData } from "./private.ts";
