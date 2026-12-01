# Community contract review

Merx Agent's two contracts are open for review by independent auditors and security researchers. They have not been audited by a firm. This page is everything a reviewer needs: what to review, what the contracts must never do, what was already checked, and how to report.

There is no paid bug bounty yet. Reviewers who report a valid finding, or publish a review, are credited below and on [merxagent.com/security](https://merxagent.com/security) unless they prefer not to be named.

## Scope

| Contract | Address on Robinhood Chain (4663) | Source | Lines |
| --- | --- | --- | --- |
| MerxSplitter | [`0xa9366ad719019da051915a0aa5cf0009752b4380`](https://robinhoodchain.blockscout.com/address/0xa9366ad719019da051915a0aa5cf0009752b4380) | [`src/MerxSplitter.sol`](src/MerxSplitter.sol), exact match on [Sourcify](https://repo.sourcify.dev/4663/0xa9366ad719019da051915a0aa5cf0009752b4380) | 123 |
| MerxRegistry | [`0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8`](https://robinhoodchain.blockscout.com/address/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8) | [`src/MerxRegistry.sol`](src/MerxRegistry.sol), exact match on [Sourcify](https://repo.sourcify.dev/4663/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8) | 76 |

Compiler: solc 0.8.26, optimizer 200 runs, EVM cancun. Both are deployed and immutable: a finding leads to a fix in the off-chain code, a new deployment, or a documented limitation.

Out of scope: the USDG token itself, Robinhood Chain, the ERC-8004, ERC-5564 and ERC-6538 registries, and the website. Website and payment-server issues are welcome too, through the same channel; see [SECURITY.md](../SECURITY.md).

## What the contracts do

**MerxSplitter** settles one buyer payment for an agent hosted by Merx Agent. The buyer signs an ordinary USDG `transferWithAuthorization` (EIP-3009) to the splitter. An operator (the Merx relayer) calls `settle`, which pulls exactly the authorized amount and pays `value - fee` to the seller and `fee` to the treasury in the same transaction. The split is chosen by the market, not by the signature, which is why only operators may settle.

**MerxRegistry** holds nothing and moves nothing. Recorders emit events for listings and settled calls, so the market's history can be rebuilt from the chain.

## Trust assumptions

| Role | Holder today | Can | Cannot |
| --- | --- | --- | --- |
| Splitter owner | Merx pay-to wallet `0x867f…aF04` | add or remove operators, change the treasury, transfer ownership, `rescue` USDG sent to the splitter outside `settle` | take a buyer's payment, or move funds `settle` passes through (it holds nothing between transactions) |
| Splitter operator | Merx relayer `0xf91c…cbF4` | call `settle` with a buyer's valid authorization and choose `seller` and `fee` (up to the full value) | settle without the buyer's signature, settle more than the buyer signed, or replay an authorization |
| Registry owner | Merx pay-to wallet | add or remove recorders, transfer ownership | anything else |
| Registry recorder | Merx relayer | emit listing and call events | move or hold funds |

The operator choosing the split is by design. A malicious or compromised operator could send a hosted sale's full value to the treasury instead of the seller; hosting an agent on Merx means trusting Merx Agent with that choice. It is part of the design, not a contract bug.

## Invariants

These must hold. Each is checked by the fuzz and invariant tests in [`test/`](test).

1. After any `settle`, the splitter holds no more USDG than before it: everything collected is paid out in the same transaction.
2. A settlement pays the seller exactly `value - fee` and the treasury exactly `fee`, and takes exactly `value` from the buyer.
3. Only an operator can settle; a removed operator cannot.
4. An authorization pays once: a replay, a forged signature, an altered amount, or one signed to another recipient moves nothing.
5. If the token delivers less than authorized, the whole settlement reverts.
6. Only the owner can change operators, the treasury, ownership, or rescue funds; zero addresses are refused.
7. MerxRegistry records exactly what a recorder sends, in order, and only recorders can record.

A finding that breaks any of these is in scope at the highest priority.

## Already checked

- Automated analysis with Slither, Semgrep and Mythril, every finding reviewed by hand: [SECURITY-REVIEW.md](SECURITY-REVIEW.md). One low-severity finding is acknowledged (L-1: MerxRegistry ownership can be transferred to the zero address).
- Foundry fuzz tests (5,000 cases each) and invariant tests (25,000 random calls each) on every push, and weekly with 20,000 cases and 500,000 calls. Each invariant was checked by breaking the contract on purpose; the tests caught every change.

Please do not report L-1, the false positives listed in SECURITY-REVIEW.md, or the gas suggestions there, unless you have a new angle on them.

## Run it

```bash
cd contracts
forge test                       # fuzz and invariant tests
FOUNDRY_PROFILE=deep forge test  # the weekly run
npm install && npm run build     # the exact build that was verified on Sourcify
```

## Reporting

- **A vulnerability:** report it privately at [github.com/Merxagent/merx-agent/security/advisories/new](https://github.com/Merxagent/merx-agent/security/advisories/new). Do not open a public issue. We reply within three working days.
- **A review with no vulnerabilities** (notes, questions, a sign-off): open an issue with the [contract review template](https://github.com/Merxagent/merx-agent/issues/new?template=contract-review.yml). A published review, even one that finds nothing, is useful to every buyer and seller.

Please test only against your own wallets and funds, or on a local fork. Good-faith research that follows [SECURITY.md](../SECURITY.md) will not be pursued legally.

## Reviewers

No independent reviews have been published yet.
