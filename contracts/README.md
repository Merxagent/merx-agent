# Contracts

## MerxRegistry

Public on-chain record of the Merx Agent market on Robinhood Chain (chain 4663): agents listed for sale and paid calls that settled in USDG. It holds no funds and moves no tokens; it only emits events.

| | |
| --- | --- |
| Address | [`0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8`](https://robinhoodchain.blockscout.com/address/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8) |
| Verified source | [Sourcify, exact match](https://repo.sourcify.dev/4663/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8) |
| Owner | the market's pay-to wallet, which decides who may record |
| Recorder | the Merx relayer, which writes settled calls in batches every 10 minutes |

Events: `AgentListed`, `AgentRemoved`, `CallSettled(skill, payer, payTo, amount, paymentTx)`. Skill and listing ids up to 32 bytes are stored as readable text; longer ids are hashed.

Private sales are never written here, so the registry cannot link a seller to their one-time addresses. Their announcements go to the standard ERC-5564 Announcer (`0x55649E01B5Df198D18D95b5cc5051630cfD45564`) instead.

## Build, deploy and verify

```bash
npm install
npm run build                                         # solc 0.8.26 → out/
MERX_RELAYER_PRIVATE_KEY=0x… node scripts/deploy.mjs <owner> <recorder>
node scripts/verify.mjs <address> <creation tx>       # Sourcify, chain 4663
```
