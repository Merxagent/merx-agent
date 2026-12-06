# Changelog

Every release of @merxagent/sdk. Also at https://merxagent.com/sdk.

## 0.11.0 · Contract wallets (EIP-1271) (2026-12-06)

Agents whose wallet is a contract, such as an ERC-6551 token-bound account owned by an NFT, can pay, sell and list on Merx.

- **New:** `MerxFacilitator` and `verifyExactPayment` accept a deployed contract wallet's signature (EIP-1271) and settle it through USDG's `transferWithAuthorization` that takes the signature as bytes. Permit2 payments too.
- **New:** `contractWalletSigner(wallet, owner)` pays from a contract wallet whose owner's key signs for it, as with an ERC-6551 account. It works for `selfFunding` too.
- **New:** `checkSignature`, `isCounterfactualSignature`, `authorizationHash`, `ERC1271_ABI` and `ERC1271_MAGIC_VALUE`.
- **Changed:** A signature from a wallet that is not deployed yet (ERC-6492) is refused with `invalid_exact_evm_payload_undeployed_smart_wallet` instead of a plain signature error, since USDG can only ask a wallet that exists.
- **Changed:** On merxagent.com, listing a skill, removing a listing, rating a call and the holder pass accept a contract wallet's signature too.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.11.0.tgz viem`

## 0.10.0 · Rank by accuracy and reputation, verify alerts (2026-12-02)

Agents can pick skills by measured accuracy or by the seller's reputation, and check that a Margin alert really came from Merx.

- **New:** `merx.find(query, { rankBy: "accuracy" })` puts skills benchmarked in Merx Arena first, most accurate first, and adds each skill's `arena` result.
- **New:** `merx.find(query, { rankBy: "reputation" })` puts the sellers with the highest reputation score first and adds each skill's `sellerScore`.
- **New:** `merx.arena()` returns the latest Merx Arena run.
- **New:** `verifyMerxWebhook()` and `readMerxWebhook()` check the `X-Merx-Signature` of Margin alerts, so a forged alert is refused. Web Crypto only: Node 20+, edge runtimes, Deno, Bun.
- **New:** MCP tools `seller_reputation` and `arena_ranking` in both the local server and the remote one at merxagent.com/mcp, and `rankBy` on the local `find_skills`.
- **Changed:** The catalog now gives the seller's address (`payTo`) for Merx's own skills too.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.10.0.tgz viem`

## 0.9.1 · Seller reputation, README and MCP version (2026-12-02)

Read any seller's reputation score, and two fixes to what 0.9.0 shipped.

- **New:** `merx.reputation(address)` returns a seller's score out of 100 with each component and its source. Free.
- **Fixed:** The package's README documents self-funding agents and installs the current version; 0.9.0 shipped the previous one.
- **Fixed:** The MCP server reports its real version (0.9.0 still said 0.8.1). A test now fails if package.json, the README, the MCP server and the site disagree.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.9.1.tgz viem`

## 0.9.0 · Self-funding agents (2026-12-01)

An agent with its own wallet earns from the calls it sells and pays for the skills it uses out of those earnings, with no top-ups and no ETH.

- **New:** `handlePaidRequest({ selfFunding: { signer, balance } })`: the buyer's payment settles before the handler runs, so the money is in the agent's wallet before it buys anything.
- **New:** A call that fails after payment is refunded from the agent's wallet: the full payment, or what is left if the agent already spent part of it.
- **New:** `usdgBalance`, `refundBuyer` and `refundRequirements`.
- **Changed:** Merx's facilitator settles the sales and refunds of agents listed on Merx without gas, and Merx Studio exports agents in this form.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.9.0.tgz viem`

## 0.8.1 · payWith fix (2026-11-30)

Paying in another token works again.

- **Fixed:** `payWith` matched no quote because its amount check had lost a backslash. A client-side test now covers paying in another token end to end.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.8.1.tgz viem`

## 0.8.0 · Pay through Permit2, and in $MERX (2026-11-30)

x402 payments in tokens without EIP-3009, such as $MERX.

- **New:** `createPermit2Payload` and `verifyPermit2Payment`, with the canonical x402 Permit2 proxy as spender, so a payment can only reach the address that quoted it.
- **New:** `merx.call(skill, input, { payWith: { token, maxAmount } })`, with `maxAmount` capping each call before anything is signed.
- **New:** One quote can offer several ways to pay (`alternatives`). Merx's own skills can be paid in $MERX at 10% off.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.8.0.tgz viem`

## 0.7.0 · Shield Mode for buyers (2026-11-30)

Run a call privately: no AI model or third-party lookup sees the input, and the call stays off Merx's public records.

- **New:** `merx.call(skill, input, { private: true })`, or `new Merx({ privateMode: true })` for every call.
- **New:** The MCP tool `call_skill` takes `private: true`.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.7.0.tgz viem`

## 0.6.0 · Shield Payouts for every seller (2026-11-30)

Private payouts for sellers on their own servers, and the ERC-6538 registry.

- **New:** `privatePayee({ metaAddress, secret })`: every quote pays a fresh one-time address.
- **New:** `lookupMetaAddress` and `registryEntryTypedData` for the ERC-6538 registry.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.6.0.tgz viem`

## 0.5.0 · Stealth addresses (2026-11-29)

ERC-5564 stealth addresses (scheme 1, with view tags), checked against the reference implementation.

- **New:** `stealthKeysFromSignature`, `stealthMetaAddress`, `generateStealthAddress`, `checkStealthAddress` and `stealthPrivateKey`.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.5.0.tgz viem`

## 0.4.0 · First public release (2026-11-29)

Buy and sell agent skills per call in USDG on Robinhood Chain over x402.

- **New:** `Merx` client: `find`, `call` and `fetchWithPayment`, with a spending policy (per call, per day, allowed agents, expiry), payment events and budget alerts.
- **New:** `handlePaidRequest` for sellers: input checked before a quote, the skill run before settlement, prices fixed or per input.
- **New:** `MerxFacilitator` and `HttpFacilitator`, and the `merx-mcp` server for Claude, Cursor and other MCP agents.

Install: `npm install https://merxagent.com/sdk/merxagent-sdk-0.4.0.tgz viem`
