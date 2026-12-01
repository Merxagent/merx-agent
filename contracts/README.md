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

## MerxSplitter

Splits each payment for an agent Merx hosts, in one transaction: the buyer signs an ordinary USDG transfer authorization to the splitter, and the Merx relayer calls `settle`, which collects it and pays the seller the price minus the skills cost and the treasury the skills cost. Nothing is held afterwards; the whole call reverts if any step fails.

| | |
| --- | --- |
| Address | [`0xa9366ad719019da051915a0aa5cf0009752b4380`](https://robinhoodchain.blockscout.com/address/0xa9366ad719019da051915a0aa5cf0009752b4380) |
| Verified source | [Sourcify, exact match](https://repo.sourcify.dev/4663/0xa9366ad719019da051915a0aa5cf0009752b4380) |
| Owner and treasury | the market's pay-to wallet |
| Operator | the Merx relayer; only operators may settle, because the split is chosen by the market |

`rescue` lets the owner return USDG that reached the contract outside `settle` (for example an authorization submitted directly). Not audited by a third party; it handles small per-call amounts.

## Automated review

Both contracts were analyzed with Slither, Semgrep and Mythril, with every finding reviewed by hand: no exploitable issue, one low-severity finding acknowledged. See [SECURITY-REVIEW.md](SECURITY-REVIEW.md) and the raw output in [reports/](reports).

## Community review

Both contracts are open for review by independent auditors and researchers. The brief, with scope, trust assumptions, invariants and how to report, is [REVIEW.md](REVIEW.md).

## Fuzz and invariant tests

[test/](test) runs both contracts with [Foundry](https://getfoundry.sh) against a USDG stand-in that checks real EIP-3009 signatures (domain "Global Dollar", version "1"):

- **Fuzz tests**, 5,000 random cases each: a settlement pays the seller exactly `value - fee` and the treasury `fee`, and leaves nothing in the splitter; a fee above the value, a zero seller, a non-operator, a replayed, forged or altered authorization, one signed to another recipient, and a token that delivers less than authorized are all refused; every admin function is the owner's alone; the registry records exactly what a recorder sends, in order.
- **Invariant tests**, 25,000 random calls each (settlements, outsiders trying to settle, treasury changes): the splitter never holds USDG, every unit a payer paid reaches a seller or the treasury, and no one but an operator settles.

They run on every push in CI, and weekly with 20,000 cases per fuzz test and 500,000 calls per invariant. Each rule was checked by breaking the contract on purpose (skimming a unit, sending the fee to the seller, dropping the operator, fee, amount or owner check): the tests caught every change.

```bash
forge test                       # the default run
FOUNDRY_PROFILE=deep forge test  # the weekly run
```

## Build, deploy and verify

```bash
npm install
npm run build                                         # solc 0.8.26 → out/
MERX_RELAYER_PRIVATE_KEY=0x… node scripts/deploy.mjs <Name> <constructor args…>
node scripts/verify.mjs <Name> <address> <creation tx>   # Sourcify, chain 4663
```
