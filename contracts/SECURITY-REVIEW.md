# Automated security review

**This is automated analysis, not an audit.** Three open-source analyzers were run on both contracts and every finding was reviewed by hand. No third party has audited these contracts.

| | |
| --- | --- |
| Date | 2026-11-30 |
| Code | commit `58a4f79` of this repository, `contracts/src` |
| Contracts | [MerxSplitter](https://repo.sourcify.dev/4663/0xa9366ad719019da051915a0aa5cf0009752b4380) and [MerxRegistry](https://repo.sourcify.dev/4663/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8), both an exact match on Sourcify, so this is the code that runs on chain 4663 |
| Compiler | solc 0.8.26, optimizer 200 runs, EVM cancun (as deployed) |
| Checked on chain | MerxSplitter `token()` is USDG (`0x5fc5…d168`); owner and treasury are the Merx pay-to wallet (`0x867f…aF04`); the only `OperatorSet` event since deployment is for the Merx relayer (`0xf91c…cbF4`) |

## Result

No exploitable issue was found. One low-severity finding is acknowledged; everything else is a false positive or a gas suggestion.

| Tool | Version | Findings | Exploitable |
| --- | --- | --- | --- |
| [Slither](https://github.com/crytic/slither) (Trail of Bits) | 0.11.6, 102 detectors | 5 | 0 |
| [Semgrep](https://semgrep.dev) with [Decurity smart-contract rules](https://github.com/Decurity/semgrep-smart-contracts) | 1.186.0, rules `2e878a8`, 57 rules | 4 | 0 |
| [Mythril](https://github.com/Consensys/mythril) (symbolic execution) | 0.24.8 | 1 (Registry: none) | 0 |

Raw output of each tool is in [`reports/`](reports).

## Findings

### L-1 · MerxRegistry: ownership can be transferred to the zero address (acknowledged)

Slither `missing-zero-check`, constructor and `transferOwnership`. A mistaken transfer to `address(0)` would leave nobody able to add or remove recorders.

Impact is limited: the registry holds no funds and only emits events, and the current recorder would keep working. The deployed contract cannot be changed, and this source must keep matching the verified bytecode, so it is not modified here. Ownership transfers are checked by hand before they are sent. MerxSplitter already rejects the zero address everywhere.

### False positives

| Tool and rule | Where | Why it does not apply |
| --- | --- | --- |
| Slither `reentrancy-balance` (rated High) | `MerxSplitter.settle` | `settle` can only be called by an operator (the Merx relayer). The only external calls go to `token`, which is immutable and set to USDG at deployment, and USDG is not an operator, so it cannot call back into `settle`. The balance check confirms the authorization moved exactly `value`. |
| Slither `reentrancy-events` | `settle`, `rescue` | Events are emitted after the token transfers. Both functions are restricted (operator, owner) and only call USDG, so nothing can observe or interleave the order. |
| Mythril SWC-107 "state access after external call" | `MerxSplitter.settle` | Mythril's sequence deploys the contract with the attacker's address as both `token` and operator. The deployed contract uses USDG as the token and the Merx relayer as the only operator. |
| Semgrep `basic-arithmetic-underflow` | `value - fee` in `settle` | Guarded by `if (fee > value) revert FeeAboveValue()`, and Solidity 0.8 reverts on underflow anyway. |

### Gas suggestions (not applied)

Semgrep suggests a `payable` constructor (both contracts) and an `unchecked` loop counter in `MerxRegistry.recordCalls`. Each saves a few gas, and applying them would mean redeploying, so they are left as is.

## Reproduce

From `contracts/`:

```bash
# Slither
docker run --rm -v "$PWD":/c -w /c trailofbits/eth-security-toolbox bash -c \
  'solc-select install 0.8.26 && solc-select use 0.8.26 && slither src/ --compile-force-framework solc --solc-args "--optimize --optimize-runs 200 --evm-version cancun"'

# Semgrep with the Decurity rules
git clone --depth 1 https://github.com/Decurity/semgrep-smart-contracts /tmp/rules
docker run --rm -v "$PWD":/src -v /tmp/rules:/rules -w /src semgrep/semgrep semgrep scan --metrics=off --config /rules/solidity src/

# Mythril, with solc 0.8.26 from binaries.soliditylang.org (sha256 checked against list.json)
echo '{"optimizer":{"enabled":true,"runs":200},"evmVersion":"cancun"}' > /tmp/settings.json
docker run --rm -v /path/to/solc:/usr/local/bin/solc:ro -v /tmp/settings.json:/settings.json:ro -v "$PWD":/c -w /c \
  mythril/myth analyze src/MerxSplitter.sol:MerxSplitter --solc-json /settings.json --execution-timeout 400 -t 3
```

Aderyn (Cyfrin) was also considered; it has been retired by its maintainers and its downloads withdrawn, so it was not used.
