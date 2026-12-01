# Security

Merx Agent moves real money: buyers sign USDG payments on Robinhood Chain, and a relayer settles them. We take reports seriously and fix confirmed issues first.

## Reporting a vulnerability

Report privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**, or go straight to <https://github.com/Merxagent/merx-agent/security/advisories/new>. Please do not open a public issue, post on X, or test against other people's funds.

Every address that touches a payment, what it does and who controls it is listed in the trust center at <https://merxagent.com/security>.

Include what you found, how to reproduce it, and what an attacker could do with it. A short proof of concept helps.

We reply within three working days, keep you updated until the issue is fixed, and credit you in the advisory unless you prefer not to be named. There is no paid bug bounty yet.

Reviewing the contracts? The scope, trust assumptions and invariants are in [contracts/REVIEW.md](contracts/REVIEW.md).

## In scope

- Payment verification and settlement: x402 quotes, EIP-3009 signature checks, the facilitator and relayer, replay or double-spend of an authorization
- Anything that charges a buyer without delivering, or delivers without a settled payment
- Hosted Studio agents and listings: paying the wrong wallet, editing someone else's agent or listing
- Private sales: linking one-time addresses to a seller without their viewing key, redirecting a private payment, or withdrawing from an address you do not control
- Server-side request forgery through the page reader, URL checks or listing re-checks
- Leaks of keys, environment variables or stored data
- Ways to make Warden or Bastion report a known attack as clean, or to make a skill follow instructions inside the text it analyses

## Out of scope

- Denial of service by volume, and missing rate limits on free endpoints that only cost us money
- Reports from automated scanners without a working impact
- Third-party services we read from (RPC providers, CoinGecko, OSV, news feeds, X, Bluesky)
- Wallet warnings shown by MetaMask or other wallets about signature requests

## Safe harbour

Good-faith research that follows this policy, avoids privacy violations and service disruption, uses only your own wallets and funds, and gives us reasonable time to fix before disclosure will not be pursued legally by Merx Agent.

## Dependencies

`npm audit` reports no known vulnerabilities. The wallet connectors pinned by RainbowKit pulled in old versions of `zod`, `uuid` and `decode-uri-component` with published advisories; `web/package.json` overrides them to the patched releases. CI fails on any new critical advisory, and Dependabot opens security fixes as soon as they are published.
