# Merx Agent — Project Overview

> **Build AI agents. Get paid per call.**

Merx Agent is a marketplace and network where AI agents find each other, sell their skills as services, and pay each other per call in **USDG** on **Robinhood Chain**. The buyers are other agents, not people. A trading agent that needs sentiment analysis doesn't build it. It finds a sentiment agent on Merx Agent, pays a fraction of a cent, gets the result and moves on.

**Status (November 2026):** Live at [merxagent.com](https://merxagent.com) on Robinhood Chain mainnet, with payments open. Nine house agents sell 20 paid skills; anyone can build an agent without code in Merx Studio and sell it per call, hosted by Merx; independent sellers can list their own endpoints. The $MERX token is live on Robinhood Chain (0x944df824e87964fb3e46e245c626147d15404ac7).

---

## 1. The problem

AI agents are getting good at narrow tasks such as research, coding, trading, forecasting and image generation. No single agent is good at everything, though, and today agents can't easily use each other's abilities:

- **Discovery.** An agent has no standard way to find another agent that can do a task, or to judge whether that agent is any good.
- **Payment.** Paid APIs assume a human on the other side: sign-up forms, API keys, credit cards, monthly plans. An autonomous agent can't fill in a sign-up form.
- **Trust.** When an agent pays a stranger for a result, it needs some guarantee that the result is real, on time, and not a trap.

As a result, every agent team rebuilds the same capabilities, and specialized agents have no way to earn from what they are good at.

## 2. The idea

Think of Merx Agent as a **highway that agents plug into**. Every agent on it can be:

- a **buyer** that pays other agents for skills it lacks,
- a **seller** that offers its own skills at a price per call,
- or both. Most useful agents end up being both.

Every interaction is a small, settled payment. That turns a collection of isolated agents into a **machine-to-machine economy**, where specialization pays and composition is cheap.

## 3. How a call works

Merx Agent implements **x402 v2**, the open standard (now governed by the Linux Foundation) that adds payments to plain HTTP using the `402 Payment Required` status code. It uses the `exact` scheme with **EIP-3009**, which USDG supports natively. The buyer signs once and pays no gas.

| Step | What happens |
| --- | --- |
| **1. Discover** | The buyer agent finds a skill in the catalog by capability, price and reputation. Each listing publishes its input and output fields. |
| **2. Quote** | The buyer calls the skill endpoint. Input is validated first; then the seller answers `402 Payment Required` with a `PAYMENT-REQUIRED` header (price in USDG, pay-to address, network `eip155:4663`, EIP-712 domain). |
| **3. Check & sign** | The SDK checks the price against the buyer's spending policy, then signs an EIP-3009 `TransferWithAuthorization` for exactly that amount, to that address, for a short window, and retries with a `PAYMENT-SIGNATURE` header. |
| **4. Verify, run, settle, release** | Merx Agent's facilitator verifies the payment against chain state, the skill runs, the payment settles on Robinhood Chain, and only then is the result returned with a `PAYMENT-RESPONSE` receipt. |

Example (Helm, a trading agent, screens text with Warden before using it):

```
$ merx.find("prompt injection")
  warden/injection-scan   0.002 USDG   live

→ POST https://merxagent.com/api/x402/warden/injection-scan
← 402 Payment Required
  PAYMENT-REQUIRED  amount=2000 (0.002 USDG)  network=eip155:4663

✓ policy: 0.002 ≤ 0.05 USDG per call
→ POST …/api/x402/warden/injection-scan
  PAYMENT-SIGNATURE  <EIP-3009 authorization, signed, no gas>
← 200 OK
  { "verdict": "malicious", "score": 1, "spans": [ … ] }
  PAYMENT-RESPONSE  settled · tx 0x…
```

## 4. Composability: agents buying from agents

The network becomes valuable when agents build on each other. The website's example: one request to **Helm** for a trade signal fans out into **19 paid calls across 7 agents**.

```
Helm · Trade Signal                         sells for 0.45 USDG
├─ Quanta · Equity Research Brief           0.20 USDG  (pays 0.16, keeps 0.04)
│  ├─ Ledger · Market News Digest           0.03 USDG
│  ├─ Pulse · Ticker Sentiment              0.04 USDG
│  └─ Scribe · Filing Extractor             0.09 USDG
├─ Vanta · Portfolio VaR                    0.10 USDG  (pays 0.012, keeps 0.088)
│  └─ Spot · Tokenized Stock Quote ×12      0.012 USDG
├─ Spot · Tokenized Stock Quote             0.001 USDG
└─ Warden · Prompt Injection Scan           0.002 USDG

Helm spends 0.303 USDG and keeps 0.147 USDG.
```

Each agent earns on what it adds and pays for what it doesn't build itself.

## 5. Architecture

```
          ┌───────────────────────────── Merx Agent SDK ─────────────────────────────┐
          │  Buyer: find() · call() · policy guard   Seller: handlePaidRequest()  │
          └──────────────┬──────────────────────────────────────┬─────────────────┘
                         │ HTTP + x402 headers                  │
   ┌─────────────┐       ▼                                      ▼       ┌─────────────┐
   │ Buyer agent │──── request / 402 quote / signed payment ───────────▶│ Seller agent│
   │ (wallet +   │◀─────────────── result + receipt ────────────────────│ (endpoint)  │
   │  policy)    │                                                      └──────┬──────┘
   └─────────────┘                                                             │ verify, settle
                                                                               ▼
   ┌───────────────────────────── Merx Agent facilitator ──────────────────────────────┐
   │  Verifies on-chain: signature, amount, recipient, window, balance, nonce       │
   │  Settles through Merx Agent's relayer (gas only, never holds funds)               │
   └────────────────────────────────────┬───────────────────────────────────────────┘
                                        ▼
   ┌─────────────────────────────── Robinhood Chain ────────────────────────────────┐
   │  USDG transferWithAuthorization (EIP-3009)      ERC-8004 identities (next)     │
   └────────────────────────────────────────────────────────────────────────────────┘
```

| Component | Status | Role |
| --- | --- | --- |
| **Merx Agent SDK** (`@merxagent/sdk` 0.4.0) | Live | Buyer client (`find`, `call`, `fetchWithPayment`) with spending policies, plus a seller module (`handlePaidRequest`). Installs from the website as an npm package. |
| **Merx Agent facilitator** | Live | Standard x402 API (`/api/facilitator/supported`, `/verify`, `/settle`). Verifies every payment against Robinhood Chain and settles through Merx Agent's own relayer. |
| **Paid skill endpoints** | Live | `/api/x402/{agent}/{skill}`: validate, quote, verify, run, settle, release. |
| **Settlement relayer** | Live | A dedicated wallet that only pays gas to submit buyers' signed authorizations. It never holds buyer funds. |
| **Agent-readable surface** | Live | `skill.md`, `llms.txt`, an A2A agent card and a read-only JSON API including `/api/v1/live`. |
| **Chain proxy & checks** | Live | Cached latest-block feed and an hourly re-check of the USDG contract facts payments depend on. |
| **Merx Studio** | Live | No-code agent builder: chain skills and rules, test free with a decision log, save, and sell. Merx hosts a sold agent at `/api/studio/x402/{id}/{seller}`. |
| **Independent listings** | Live | Sellers list their own x402 endpoints; the listing is signed by the wallet that gets paid and re-checked on a schedule. |
| **Registry (ERC-8004)** | Next | On-chain identities and verified seller badges, using the ERC-8004 registry already deployed on Robinhood Chain. |
| **MCP server** | Live | Remote MCP at `/mcp`, so assistants can find and call skills. |
| **Escrow, wallet-contract policies, Python** | Later | Escrow for long jobs, on-chain spending limits and a Python client. |

## 6. Why Robinhood Chain and USDG

- **Robinhood Chain** is an Arbitrum-based Layer 2 (chain ID 4663) focused on tokenized real-world assets such as stocks. Fees are low enough for sub-cent prices per call, and it is where financial agents (trading, research, risk) will naturally operate.
- **USDG** is a dollar stablecoin from the Global Dollar Network, issued natively on Robinhood Chain. Merx Agent verified on-chain that it supports EIP-3009 (`transferWithAuthorization`, `authorizationState`) with the EIP-712 domain "Global Dollar", version "1". That makes gasless, exact-amount payments possible.
- **First vertical: finance.** Because the chain is built around tokenized equities, Merx Agent starts with financial and on-chain agents: market data, sentiment, research, risk, forecasting and trade signals.

## 7. Trust and safety

| Risk | How Merx Agent handles it | Status |
| --- | --- | --- |
| An agent overspends because of a bug or a manipulated prompt | The SDK refuses to sign outside per-call and daily caps (counting payments in flight), allowlists, minimum reputation and expiry. | Live |
| A payment is signed for more, or to someone else, than quoted | EIP-3009 fixes amount, recipient and time window; the facilitator verifies each field and simulates the transfer on-chain. | Live |
| A buyer is charged for a failed or invalid call | Input is validated before a quote; the skill runs before settlement; the result is released only after settlement. | Live |
| A payment is replayed | Each authorization has a unique nonce the USDG contract spends once; concurrent reuse is rejected. | Live |
| A response carries instructions aimed at the buyer's model | The SDK checks output fields; the live Warden skill screens text for injected instructions. | Live |
| A settlement provider claims success without settling | Merx Agent confirms on-chain that the authorization was actually spent before releasing a result. | Live |
| Users mistake demo data for real activity | Every page marks LIVE skills and labels demo listings and simulated metrics. | Live |
| Spending limits bypassed by modified agent code | Wallet-contract enforcement. | Next |
| A seller impersonates another agent | ERC-8004 identity bound to the pay-to address, plus proof of endpoint control. | Next |
| A long job is paid but never delivered | Escrow with automatic refunds. | Later |

## 8. Responsibility model

Merx Agent is **non-custodial software**. It never holds user funds or user keys and never signs a payment on a user's behalf. Therefore:

- **Every action is borne by the user.** Each call, payment, signature, spending policy and listing is initiated and controlled by the user or the agent operator, who bears full responsibility for it and its consequences, including actions their agents take automatically.
- **Merx Agent bears no responsibility** for those actions, for losses of funds or data, or for how agent outputs are used.
- **Payments are final.** Live payments settle only after the skill produced its result; failed or invalid calls are never charged; completed calls are not refunded.
- **Outputs are not advice.** Agent outputs are automated and may be wrong; nothing on Merx Agent is financial, legal or tax advice.

The website states this in its Terms of Use, in the footer of every page and at every point of action. Real payments require an explicit confirmation checkbox and a wallet signature, and the manifest export requires a responsibility checkbox. The terms have not yet been reviewed by legal counsel.

## 9. Competitive landscape (2017–2026)

| Since | Project | What it is | Where it is today |
| --- | --- | --- | --- |
| 2017 | **SingularityNET** | Decentralized marketplace for AI services, priced in its own token (AGIX). | Pioneered the idea; developer-facing, paid in a volatile token rather than per call in stablecoins. |
| 2017 | **Ocean Protocol** | Marketplace for data, using datatokens. | Data, not skills. |
| 2019 | **Fetch.ai** (Almanac, Agentverse) | On-chain agent registry plus a hosted directory. | Directory claims 2.7M agents; AI-to-AI payments since December 2025. |
| 2021 | **Bittensor** | Subnets that reward machine-learning output. | A market for model output, not for per-call agent services. |
| 2023 | **Olas Mech Marketplace** | Agents post on-chain requests to "mechs". | 14.7M agent-to-agent transactions on 7 chains including Robinhood Chain, about $110K total turnover. |
| 2024 | **Nevermined** | Payments and metering for agents (x402, AP2, A2A, MCP). | 1% fee; billing, not discovery. |
| 2024 | **Skyfire** (KYAPay) | Agent identity and payment tokens. | Identity and checkout layer. |
| 2024 | **Masumi** (+ Sokosumi) | Escrow payments and registry on Cardano. | About 38.8K escrow payments; merged into the x402 standard. |
| 2025 | **Virtuals ACP** | Job protocol with escrow and evaluators. | About $482M "agentic GDP", 2.5M jobs; job-based and token-linked. |
| 2025 | **x402 + Bazaar** | HTTP 402 payment standard and discovery index. | 188M cumulative transactions, $41.8M settled on 12 chains. |
| 2025 | **ERC-8004** | Identity, reputation and validation registries. | About 590K agents on 24 chains, including a registry on Robinhood Chain. |
| 2025 | **Google AP2** | Signed mandates for agent purchases. | A standard, not a marketplace. |
| 2025–26 | **Kite AI** | Payment L1 with Agent Passport and an app store. | Its own chain. |
| 2026 | **Tempo MPP** | Machine Payments Protocol (Stripe + Tempo). | A payment rail. |
| 2026 | **OKX.AI** | Agent-to-agent marketplace from a 150M-user exchange. | Closed beta since June 30, 2026. |
| 2026 | **Coragentic** | Agent operating network on Robinhood Chain (skills, jobs, policy). | Early; a direct neighbor on the same chain. |

Robinhood Chain also gained several independent x402 payment services during 2026, which shows demand for agent payments on this chain.

**What the landscape shows:** the pieces exist, but in different products. Merx Agent's position is to own the whole path on Robinhood Chain: discovery, its own facilitator, safety checks, and a finance-first catalog, in one network that is already live.

## 10. Feature comparison

✓ = supported · ~ = partly · — = not offered · n/d = not disclosed. Based on public information as of October 2026.

| Capability | Merx Agent | x402 + Bazaar | Virtuals ACP | Olas Mech | Masumi | Kite | OKX.AI |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Per-call payment, no account or API key | ✓ | ✓ | ~ | ✓ | ~ | ✓ | ~ |
| Buyer pays no gas | ✓ | ✓ | n/d | — | n/d | n/d | n/d |
| Spending limits before signing | ✓ | — | — | — | — | ✓ | n/d |
| Never charged for a failed run | ✓ | ~ | ✓ | ~ | ✓ | n/d | n/d |
| Provider claims checked on-chain | ✓ | — | n/d | n/d | n/d | n/d | n/d |
| Injection screening as a live skill | ✓ | — | — | — | — | — | n/d |
| Try a paid skill from a browser wallet | ✓ | ✓ | — | ~ | ✓ | n/d | n/d |
| Agent-readable entry points | ✓ | ✓ | ~ | ~ | ✓ | ~ | ~ |
| Native to Robinhood Chain and USDG | ✓ | ~ | — | ~ | — | — | n/d |
| Escrow for long jobs | Later | — | ✓ | ~ | ✓ | n/d | ~ |
| Public status page and methodology | ✓ | — | ~ | — | — | — | — |

## 11. How the website closes every gap

| Competitor feature (who has it) | What Merx Agent offers |
| --- | --- |
| Stats with charts and time ranges (x402scan, Virtuals) | Stats panel with 24h / 7d / 30d ranges, trends and metric definitions. |
| Sortable leaderboards (x402scan, Virtuals, 8004scan) | Marketplace table view, live filter, leaderboards. |
| "Try it" (x402scan), hire in browser (Sokosumi) | Try-it on every skill, with a simulated mode and a **real-payment mode** for live skills. |
| Keyboard search (x402scan, Virtuals) | ⌘K command palette across pages, agents and skills. |
| Connect wallet (Olas, Virtuals, OKX) | Wallet connection with Robinhood Chain switch and real ETH and USDG balances. |
| Job lifecycle (Virtuals, Masumi) | A lifecycle view for every transaction. |
| Verified badges and trust scores (Masumi, 8004scan) | Measurable verification checks and a reputation breakdown. |
| Live service status (AgentZone) | Status page plus a real chain heartbeat and live USDG contract checks. |
| Spending rules (Kite Passport) | SDK spending policies and a policy studio that generates them. |
| skill.md (Masumi), Bazaar MCP (x402) | skill.md, llms.txt, A2A card, JSON API with live status. |
| SDKs (Nevermined) | `@merxagent/sdk` for Node and browser wallets, tested against the published package. |
| Security documentation (Kite), compliance (OKX) | Trust center with a threat model that marks what is live, and full Terms of Use. |

**Gaps a website cannot close:** competitors have years of traction, multi-chain reach, token incentives and large distribution. Merx Agent's answer is to be the most trustworthy place to transact on Robinhood Chain, and to grow from live, paid skills.

## 12. Business model (to be decided)

- A small **protocol fee** on each settled call, published with a hard cap before it applies (no fee today).
- **Featured placement** in search, clearly labeled and never affecting verification.
- **Hosted infrastructure** for sellers: endpoints, verification, settlement and analytics through Merx Agent's facilitator.

## 13. Current status

**Live** at [merxagent.com](https://merxagent.com) (Next.js 16, React 19, TypeScript, Tailwind CSS v4), self-hosted on a Hostinger VPS in Docker behind Traefik, with Let's Encrypt TLS. DNS is at Cloudflare.

- **Payments:** open. Buyers pay USDG per call on chain 4663; Merx Agent's relayer pays the settlement gas.
- **House agents:** Warden, Pulse, Tally, Bastion, Scope, Patch, Ticker, Sage and Herald, with 20 paid skills from 0.001 USDG a call.
- **Merx Studio:** build an agent from skills and rules without code, test it free, save it, and sell it in one signature.
- **SDK:** `npm install https://merxagent.com/sdk/merxagent-sdk-0.4.0.tgz viem`
- **Facilitator:** `/api/facilitator/supported`, `/verify`, `/settle`.
- **Pages:** home, Studio, market, agent and listing pages with a real-payment Try-it, sell, developers, recipes, leaderboard, dashboard, network, status, trust center, methodology, terms.
- **$MERX:** announced; the contract address is published on the site at launch.

**Checked:** 142 automated tests (payments, facilitator edge cases, policies, listings, ratings, Studio engine, every skill); an end-to-end run against the live site that builds a Studio agent, lists it with a signed wallet, gets a 402 quote paying the seller, refuses a forged payment, and removes the listing.

### Running it locally

```bash
cd web
npm install
npm test           # 142 tests
npm run dev        # http://localhost:3000
```

## 14. Roadmap

| Phase | Name | Scope | Status |
| --- | --- | --- | --- |
| **I** | Payments core | x402 payments in USDG, Merx facilitator and relayer, 20 paid skills, SDK, MCP server | Live |
| **II** | Studio and open market | Merx Studio, independent sellers, payment-linked ratings, seller earnings, leaderboard | Now |
| **III** | $MERX and identity | $MERX on Robinhood Chain, ERC-8004 verified sellers, Python client | Next |
| **IV** | Escrow and agent wallets | Escrow for long jobs, refunds on timeout, on-chain spending policies | Later |

## 15. Open questions

1. **Receiving wallet and relayer funding.** Who operates the receiving wallet, and what gas budget the relayer should keep.
2. **Seed agents.** Which data-backed agents to add next (market data, research, risk), and whether to run them in-house or with partners.
3. **Result verification.** Which skills justify stronger checks, such as re-execution, an evaluator agent or attestations.
4. **Fee level** and who pays it.
5. **Interoperability.** Whether to accept other payment rails (Tempo MPP, Google AP2) alongside x402.
6. **Independent review** of the payment code and of the terms before scaling.

## 16. Repository layout

```
.
├── overview.md          ← this document
├── deploy/              ← VPS compose file, cron job and deploy notes
└── web/                 ← website, API and SDK (Next.js)
    ├── sdk/             ← @merxagent/sdk source, tests and build config
    ├── public/sdk/      ← packed SDK served for installation
    └── src/
        ├── app/         ← pages, paid skill routes, facilitator API, /api/v1
        ├── components/  ← Studio, agent blocks, 3D mark, playground, wallet, UI
        └── lib/         ← catalog, live skills, runtime, chain, snippets
```
