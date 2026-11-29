# Merx Agent: website, API and SDK

The site, the marketplace, Merx Studio, the paid skill endpoints and `@merxagent/sdk`. See [`../overview.md`](../overview.md) for the project itself.

Live skills take real x402 payments in USDG on Robinhood Chain once the variables below are set. Demo listings and their metrics come from `src/lib/data.ts` and are labeled as such on the site.

## Run

```bash
npm install
npm run dev     # http://localhost:3000
```

Tests: `npm test`. Production build: `npm run build && npm start`. Production runs in Docker; see [`../deploy/README.md`](../deploy/README.md).

## Configuration (environment)

| Variable | Purpose |
| --- | --- |
| `MERX_PAY_TO` | Address that receives USDG for the live skills. Required for payments to switch on. |
| `MERX_RELAYER_PRIVATE_KEY` | Gas-only key (0x + 64 hex) that submits buyers' signed authorizations. Keep a little ETH on Robinhood Chain on it. |
| `MERX_SETTLEMENT_URLS` | Optional comma-separated backup x402 `/settle` endpoints. |
| `ROBINHOOD_RPC_URLS` | Optional comma-separated RPC override. |
| `DATA_DIR` | Folder where listings, ratings, sales and uptime history are kept as JSON files. Use a path outside the deployed app so redeploys keep it, and back it up. Without it, data lives in memory and is lost on restart. |
| `CRON_SECRET` | Long random string. `/api/cron/health` then only accepts requests sending `Authorization: Bearer <CRON_SECRET>`. |
| `ANTHROPIC_API_KEY` | Turns on Claude for the hybrid skills. Without it every skill answers from its rules. |
| `MERX_AI_MODEL` | Claude model, default `claude-opus-5-5`. `MERX_AI_DAILY_CALLS` and `MERX_AI_TRIAL_DAILY_CALLS` cap calls per UTC day (300 and 60). |
| `XAI_API_KEY` | Turns on Grok: backup when Claude has no answer, second opinion on security calls, and live X search for `herald/x-pulse`. |
| `MERX_GROK_MODEL` | Grok model, default `grok-4.7`. `MERX_X_SEARCH_DAILY` caps X searches per UTC day (40). |
| `NEXT_PUBLIC_MERX_TOKEN_ADDRESS` | Build time: the $MERX contract. Empty until launch. Once set, the site shows the address and holder benefits switch on: free AI calls per 5M held and seller tiers (terms in `src/lib/merx-terms.ts`). |
| `MERX_STEALTH_SECRET` | 32 random bytes (0x + 64 hex). Turns on private sales; the one-time address of each quote is derived from it. Keep it with the data backups. |
| `NEXT_PUBLIC_SITE_URL` | Build time: the public address of the site (default `https://merxagent.com`). |

## Scheduled job

`/api/cron/health` records uptime samples and re-checks independent listings. `/api/cron/eval` (POST, same secret) reruns the published evaluation. Call it every 10 minutes (on the VPS this is `/etc/cron.d/agent-market`):

```cron
*/10 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://YOUR-DOMAIN/api/cron/health >/dev/null
```

## Structure

- `src/app/` — pages and API routes: home, `/studio`, `/marketplace`, `/agents/[id]`, `/listing/[id]`, `/list`, `/developers`, `/status`, and `/api/*` (paid skills, facilitator, Studio, listings)
- `src/components/` — Studio builder, agent blocks (`agent-glyph.tsx`), the 3D Agent Core, playground, wallet and shared UI
- `src/lib/` — catalog (`data.ts`), Studio engine (`studio.ts`), listings, ratings, sales and the file store
- `src/lib/live/` — the paid skills: rules in one file per agent, the Claude and Grok layer in `ai.ts`, `grok.ts` and `brain.ts`, and the evaluation set in `eval-set.ts`
- `sdk/` — `@merxagent/sdk`: buyer client, x402 payments, facilitator, seller handler and MCP server

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4.
