// A seller's income on Merx Agent, in a form credit scorers and other agents can read without asking: what buyers paid
// an address for paid calls, from how many buyers, and how steadily. Every sale counted here is a USDG payment on
// Robinhood Chain and is also written to MerxRegistry, so each figure can be checked on chain.
//
// Only public sales are included; private sales are never recorded per seller. Payments from the seller's own address
// and from Merx's test wallets are left out, because they are not income.

import { formatUnits, getAddress, parseUnits, type Address } from "viem";
import { MERX_REGISTRY } from "./contracts.ts";
import type { Sale } from "./sales.ts";

const DAY_MS = 86_400_000;
const MONTHS = 12;
const RECENT = 20;

export interface IncomeWindow {
  calls: number;
  usdg: string;
  buyers: number;
}

export interface SellerIncome {
  address: Address;
  network: "eip155:4663";
  asOf: string;
  /** Totals over every counted sale. `usdg` is what buyers paid; for agents Merx hosts the seller kept that minus the skills cost. */
  total: IncomeWindow & { firstSaleAt: string | null; lastSaleAt: string | null; topBuyerShare: number };
  last30Days: IncomeWindow;
  last90Days: IncomeWindow;
  monthly: (IncomeWindow & { month: string })[];
  /** The latest counted sales, to spot-check against the chain. */
  recent: { tx: string; at: string; usdg: string; skill: string }[];
  excluded: { selfPayments: number; testPayments: number };
  verify: { registry: Address; event: string; how: string };
  notes: string[];
}

const iso = (ms: number) => new Date(ms).toISOString();

function window(sales: Sale[]): IncomeWindow {
  return {
    calls: sales.length,
    usdg: formatUnits(sales.reduce((t, s) => t + parseUnits(s.amount, 6), BigInt(0)), 6),
    buyers: new Set(sales.map((s) => s.payer.toLowerCase())).size,
  };
}

export function sellerIncome(address: Address, all: Sale[], opts: { testBuyers: Set<string>; now?: number }): SellerIncome {
  const now = opts.now ?? Date.now();
  const self = getAddress(address).toLowerCase();
  let selfPayments = 0;
  let testPayments = 0;
  const sales: Sale[] = [];
  for (const s of all) {
    const payer = s.payer.toLowerCase();
    if (payer === self) selfPayments++;
    else if (opts.testBuyers.has(payer)) testPayments++;
    else if (s.at <= now) sales.push(s);
  }
  sales.sort((a, b) => b.at - a.at);

  const total = window(sales);
  const byBuyer = new Map<string, bigint>();
  for (const s of sales) byBuyer.set(s.payer.toLowerCase(), (byBuyer.get(s.payer.toLowerCase()) ?? BigInt(0)) + parseUnits(s.amount, 6));
  const totalUnits = parseUnits(total.usdg, 6);
  const top = [...byBuyer.values()].reduce((m, v) => (v > m ? v : m), BigInt(0));

  const month = (ms: number) => iso(ms).slice(0, 7);
  const start = new Date(now);
  const months = Array.from({ length: MONTHS }, (_, i) => month(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - (MONTHS - 1 - i), 1)));

  return {
    address: getAddress(address),
    network: "eip155:4663",
    asOf: iso(now),
    total: {
      ...total,
      firstSaleAt: sales.length ? iso(sales[sales.length - 1].at) : null,
      lastSaleAt: sales.length ? iso(sales[0].at) : null,
      topBuyerShare: totalUnits > BigInt(0) ? Number((top * BigInt(10_000)) / totalUnits) / 10_000 : 0,
    },
    last30Days: window(sales.filter((s) => s.at > now - 30 * DAY_MS)),
    last90Days: window(sales.filter((s) => s.at > now - 90 * DAY_MS)),
    monthly: months.map((m) => ({ month: m, ...window(sales.filter((s) => month(s.at) === m)) })),
    recent: sales.slice(0, RECENT).map((s) => ({ tx: s.tx, at: iso(s.at), usdg: s.amount, skill: s.skill })),
    excluded: { selfPayments, testPayments },
    verify: {
      registry: MERX_REGISTRY,
      event: "CallSettled(bytes32 indexed skill, address indexed payer, address indexed payTo, uint256 amount, bytes32 paymentTx)",
      how: "Filter MerxRegistry's CallSettled logs on chain 4663 by payTo = this address; each paymentTx is the USDG transfer that paid for the call. Calls are written in batches every 10 minutes.",
    },
    notes: [
      "usdg is what buyers paid. For agents Merx hosts, the seller kept that minus the skills cost of each call.",
      "Payments from this address itself and from Merx test wallets are not counted. topBuyerShare is the largest single buyer's share of the total; a high share means the income depends on one buyer.",
      "Private sales are not recorded per seller and never appear here.",
    ],
  };
}
