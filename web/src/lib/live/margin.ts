// Margin · borrowing USDG against Robinhood stock tokens on Morpho Blue (Robinhood Chain). It only reads the chain and
// does arithmetic: it never builds or sends a transaction and never says whether to borrow.
//
// Morpho markets are permissionless, so anyone can open one with a token that merely calls itself "NVDA". Merx's list
// holds only markets that Morpho lists, that lend USDG, and whose collateral is a beacon proxy of the same beacon as
// every Robinhood stock token (checked on chain), so a look-alike token is never taken for the real one.

import { formatUnits, getAddress, isAddress, parseAbi, parseAbiItem, type Abi, type Address, type Hex, type PublicClient } from "viem";

export const MORPHO_BLUE: Address = "0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010";
export const USDG: Address = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
/** The beacon every Robinhood stock token on chain 4663 points to (NVDA, TSLA, AAPL, SPY, ...), read on 2026-11-30. */
export const ROBINHOOD_TOKEN_BEACON: Address = "0xe10b6f6b275de231345c20d14ab812db62151b00";
const BEACON_SLOT: Hex = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

/** Morpho-listed markets lending USDG against Robinhood stock tokens, as listed on 2026-11-30. Live state is read on chain. */
export const STOCK_MARKETS: { symbol: string; name: string; collateral: Address; id: Hex }[] = [
  { symbol: "AAPL", name: "Apple", collateral: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", id: "0x947ae981cc823024ea00b602f6ea72d049cac05d66ef096198ceeb998651c175" },
  { symbol: "AAPL", name: "Apple", collateral: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", id: "0xcaa167af7ba0422c76424fae56167b7db25bf19f4f435215e6dd7d06a943bdac" },
  { symbol: "GOOGL", name: "Alphabet Class A", collateral: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3", id: "0x7408b08b03e05ffd2d21c797489a0e77a28e4bb36acb4e827c69e805d06272b4" },
  { symbol: "GOOGL", name: "Alphabet Class A", collateral: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3", id: "0xba01f6625137b692c5dd86afb8e654b4016d7b64e36dfca4124e84bef98bc4d2" },
  { symbol: "META", name: "Meta Platforms", collateral: "0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35", id: "0x69400cfe81f2ae381b9a9f27076a4d637338379d999e9ffdfbde52f0876312ee" },
  { symbol: "NVDA", name: "NVIDIA", collateral: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", id: "0xf5ff7d546af5e72f3912d2aa723088fd0bf66fddc158714995637714d9db6e4c" },
  { symbol: "NVDA", name: "NVIDIA", collateral: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", id: "0x66306c087add8907752320b309934abcc354d21626de8115c79df49d9c214edc" },
  { symbol: "NVDA", name: "NVIDIA", collateral: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", id: "0x95312f02c1dae8407b2c80468a5657a9bd19c45ac277f1a61aa52c11444c5314" },
  { symbol: "SPCX", name: "Space Exploration Technologies Corp. Class A", collateral: "0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa", id: "0x10151e2ac82a820153520d9d77d56de1c84775e23b79bdc11e2e34282d9afa10" },
  { symbol: "SPCX", name: "Space Exploration Technologies Corp. Class A", collateral: "0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa", id: "0x21ea2a012b888120e328775c2a7bf6fb4619cf4c4c631ad1c9b6db51f8882d5a" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", collateral: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C", id: "0xeb1739b2a69dd22a4285d366a06698a01018b37c24d2994fefe19cc72f313613" },
  { symbol: "TSLA", name: "Tesla", collateral: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", id: "0x22e4598e5cc16cff0056e72d61c5f1f2f8bf5bbffc22da5277ab196939c8a59e" },
  { symbol: "TSLA", name: "Tesla", collateral: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", id: "0xe29c7d3790037800101ecbad9c45de2067698d206cbcab7c25069a9f43c9eb98" },
];
export const STOCK_SYMBOLS = [...new Set(STOCK_MARKETS.map((m) => m.symbol))];
/** A Morpho-listed market Margin trusts: the original list above, or the one refreshed from Morpho (see margin-listed.ts). */
export type ListedStock = { symbol: string; name: string; collateral: Address; id: Hex };

const MORPHO = parseAbi([
  "function idToMarketParams(bytes32 id) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)",
  "function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)",
  "function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)",
]);
const SUPPLY_COLLATERAL = parseAbiItem("event SupplyCollateral(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets)");
const IRM = parseAbi([
  "function borrowRateView((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams, (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee) market) view returns (uint256)",
]);
const ORACLE = parseAbi(["function price() view returns (uint256)", "function BASE_FEED_1() view returns (address)"]);
const FEED = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)", "function description() view returns (string)"]);
const ERC20 = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);

export type Reader = Pick<PublicClient, "multicall" | "getStorageAt" | "getLogs" | "getBlockNumber">;

const WAD = 1e18;
const YEAR = 31_536_000;
/** Stock feeds do not move while exchanges are closed, so only a price older than a long weekend counts as stale. */
const STALE_AFTER_SECONDS = 4 * 86_400;
/** The RPC answers log queries over at most this many blocks. */
const LOG_SPAN = BigInt(10_000_000);

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (n: number) => round(n * 100, 2);

export interface MarketView {
  id: Hex;
  link: string;
  collateral: { symbol: string; name: string | null; address: Address; decimals: number; robinhoodToken: boolean };
  loan: { symbol: string; address: Address; decimals: number };
  /** Liquidation loan-to-value, 0 to 1. */
  lltv: number;
  /** One whole collateral token in USDG, or null when the oracle could not be read. */
  priceUsdg: number | null;
  oracle: { address: Address; feed: string | null; updatedAt: string | null; ageHours: number | null; stale: boolean };
  borrowApyPercent: number;
  totalBorrowedUsdg: number;
  availableLiquidityUsdg: number;
  utilizationPercent: number;
  /** Extra collateral a liquidator takes on top of the debt repaid, in percent of that debt. */
  liquidationPenaltyPercent: number;
  listedByMerx: boolean;
}

interface MarketRead extends MarketView {
  /** Accrued borrow totals, to turn borrow shares into debt. */
  totals: { borrowAssets: bigint; borrowShares: bigint };
}

/** Whether a token is a beacon proxy of the Robinhood stock-token beacon, whatever it calls itself. */
export async function isRobinhoodToken(client: Pick<Reader, "getStorageAt">, token: Address): Promise<boolean> {
  const beacon = await beaconOf(client, token).catch(() => null);
  return beacon?.toLowerCase() === ROBINHOOD_TOKEN_BEACON.toLowerCase();
}

/** The beacon in a contract's EIP-1967 beacon slot, or null when the slot is empty. Throws when the chain cannot be read. */
export async function beaconOf(client: Pick<Reader, "getStorageAt">, token: Address): Promise<Address | null> {
  const slot = await client.getStorageAt({ address: token, slot: BEACON_SLOT });
  if (!slot || /^0x0*$/.test(slot)) return null;
  const address = `0x${slot.slice(-40)}` as Address;
  return /^0x0{40}$/.test(address) ? null : address;
}

const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
const ZERO: Address = "0x0000000000000000000000000000000000000000";

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] };

/** Many reads in one request through Multicall3, so a busy public RPC is asked a few times, not dozens. Failed reads are null. */
async function batch(client: Reader, calls: Call[]): Promise<unknown[]> {
  if (!calls.length) return [];
  const results = (await client.multicall({ contracts: calls as never, allowFailure: true, multicallAddress: MULTICALL3 })) as { status: string; result?: unknown }[];
  return results.map((r) => (r.status === "success" ? r.result : null));
}

/** Reads markets' live state, with interest accrued to `now`. Ids that are not Morpho markets are left out. */
export async function readMarkets(client: Reader, ids: Hex[], now = Math.floor(Date.now() / 1000), listed: ListedStock[] = STOCK_MARKETS): Promise<MarketRead[]> {
  const first = await batch(
    client,
    ids.flatMap((id) => [
      { address: MORPHO_BLUE, abi: MORPHO, functionName: "idToMarketParams", args: [id] },
      { address: MORPHO_BLUE, abi: MORPHO, functionName: "market", args: [id] },
    ]),
  );
  const base = ids
    .map((id, i) => ({ id, params: first[2 * i] as readonly [Address, Address, Address, Address, bigint] | null, state: first[2 * i + 1] as readonly bigint[] | null }))
    .filter((b): b is { id: Hex; params: readonly [Address, Address, Address, Address, bigint]; state: readonly bigint[] } => !!b.params && !!b.state && b.params[1] !== ZERO);

  // Seven reads per market, in this order: borrow rate, price, price feed, collateral symbol and decimals, loan symbol and decimals.
  const PER = 7;
  const second = await batch(
    client,
    base.flatMap(({ params: [loanToken, collateralToken, oracle, irm, lltv], state }) => [
      irm === ZERO
        ? { address: loanToken, abi: ERC20, functionName: "decimals" }
        : {
            address: irm,
            abi: IRM,
            functionName: "borrowRateView",
            args: [
              { loanToken, collateralToken, oracle, irm, lltv },
              { totalSupplyAssets: state[0], totalSupplyShares: state[1], totalBorrowAssets: state[2], totalBorrowShares: state[3], lastUpdate: state[4], fee: state[5] },
            ],
          },
      { address: oracle, abi: ORACLE, functionName: "price" },
      { address: oracle, abi: ORACLE, functionName: "BASE_FEED_1" },
      { address: collateralToken, abi: ERC20, functionName: "symbol" },
      { address: collateralToken, abi: ERC20, functionName: "decimals" },
      { address: loanToken, abi: ERC20, functionName: "symbol" },
      { address: loanToken, abi: ERC20, functionName: "decimals" },
    ]),
  );
  const feeds = base.map((_, i) => second[i * PER + 2] as Address | null).map((f) => (f && f !== ZERO ? f : null));
  const third = await batch(
    client,
    feeds.flatMap((f) => (f ? [{ address: f, abi: FEED, functionName: "latestRoundData" }, { address: f, abi: FEED, functionName: "description" }] : [])),
  );
  const tokens = [...new Set(base.map((b) => b.params[1].toLowerCase()))] as Address[];
  const family = new Map(await Promise.all(tokens.map(async (t) => [t, await isRobinhoodToken(client, t)] as const)));

  const out: MarketRead[] = [];
  let feedIndex = 0;
  base.forEach(({ id, params: [loanToken, collateralToken, oracle, irm, lltvWad], state }, i) => {
    const r = second.slice(i * PER, i * PER + PER);
    let feed: string | null = null;
    let updatedAt: number | null = null;
    if (feeds[i]) {
      const latest = third[feedIndex] as readonly bigint[] | null;
      feed = (third[feedIndex + 1] as string | null) ?? null;
      updatedAt = latest ? Number(latest[3]) : null;
      feedIndex += 2;
    }
    const price = r[1] as bigint | null;
    const collDecimals = Number(r[4] ?? 18);
    const loanDecimals = Number(r[6] ?? 6);
    const rate = irm === ZERO ? BigInt(0) : ((r[0] as bigint | null) ?? BigInt(0));

    // Interest since the last update, compounded the way Morpho does it (third-order Taylor expansion).
    const perSecond = Number(rate) / WAD;
    const x = perSecond * Math.max(0, now - Number(state[4]));
    const growth = 1 + x + (x * x) / 2 + (x * x * x) / 6;
    const borrowAssets = BigInt(Math.ceil(Number(state[2]) * growth));
    const supplyAssets = state[0] + (borrowAssets - state[2]);
    const lltv = Number(lltvWad) / WAD;
    const known = listed.find((s) => s.id.toLowerCase() === id.toLowerCase());
    const robinhoodToken = family.get(collateralToken.toLowerCase() as Address) ?? false;

    out.push({
      id,
      link: `https://app.morpho.org/robinhood/market/${id}`,
      collateral: { symbol: (r[3] as string | null) ?? "?", name: known?.name ?? null, address: getAddress(collateralToken), decimals: collDecimals, robinhoodToken },
      loan: { symbol: (r[5] as string | null) ?? "?", address: getAddress(loanToken), decimals: loanDecimals },
      lltv,
      // The oracle price is scaled by 1e36 and by the decimals of both tokens; this is one whole collateral token in loan tokens.
      priceUsdg: price === null ? null : round(Number(price) / 10 ** (36 + loanDecimals - collDecimals), 4),
      oracle: {
        address: getAddress(oracle),
        feed,
        updatedAt: updatedAt === null ? null : new Date(updatedAt * 1000).toISOString(),
        ageHours: updatedAt === null ? null : round((now - updatedAt) / 3600, 1),
        stale: updatedAt !== null && now - updatedAt > STALE_AFTER_SECONDS,
      },
      borrowApyPercent: pct(Math.exp(perSecond * YEAR) - 1),
      totalBorrowedUsdg: Number(formatUnits(borrowAssets, loanDecimals)),
      availableLiquidityUsdg: Number(formatUnits(supplyAssets > borrowAssets ? supplyAssets - borrowAssets : BigInt(0), loanDecimals)),
      utilizationPercent: supplyAssets > BigInt(0) ? pct(Number(borrowAssets) / Number(supplyAssets)) : 0,
      liquidationPenaltyPercent: pct(Math.min(1.15, 1 / (1 - 0.3 * (1 - lltv))) - 1),
      listedByMerx: !!known && robinhoodToken && getAddress(loanToken) === USDG,
      totals: { borrowAssets, borrowShares: state[3] },
    });
  });
  return out;
}

function view(m: MarketRead): MarketView {
  const { totals, ...rest } = m;
  void totals;
  return rest;
}

function marketWarnings(m: MarketView): string[] {
  const w: string[] = [];
  if (!m.listedByMerx) w.push("This market is not on Merx's list of Morpho-listed USDG markets for Robinhood stock tokens. Check its collateral and oracle yourself.");
  if (!m.collateral.robinhoodToken) w.push("The collateral is not a Robinhood stock token, whatever its name says.");
  if (m.oracle.stale) w.push(`The oracle price is ${m.oracle.ageHours} hours old. Stock feeds pause while exchanges are closed, so the real price may have moved.`);
  if (m.oracle.feed === null) w.push("The oracle's price feed could not be read, so the age of the price is unknown.");
  if (m.utilizationPercent >= 90) w.push(`${m.utilizationPercent}% of the market's USDG is already lent out, so the borrow rate can rise quickly and withdrawals by lenders can be delayed.`);
  return w;
}

export interface PositionPlan {
  network: string;
  protocol: "Morpho Blue";
  market: MarketView;
  collateralAmount: number;
  collateralValueUsdg: number;
  maxBorrowUsdg: number;
  borrow: {
    amountUsdg: number;
    ltvPercent: number;
    liquidationPriceUsdg: number;
    dropToLiquidationPercent: number;
    interestPerMonthUsdg: number;
    interestPerYearUsdg: number;
    fitsAvailableLiquidity: boolean;
  } | null;
  /** What a fall in the stock price does to the position. */
  stress: { dropPercent: number; priceUsdg: number; ltvPercent: number | null; liquidated: boolean }[];
  /** The most you can borrow and still survive a given fall in price. */
  buffers: { survivesDropPercent: number; maxBorrowUsdg: number }[];
  otherMarkets: { id: Hex; lltv: number; availableLiquidityUsdg: number; borrowApyPercent: number }[];
  warnings: string[];
  steps: string[];
}

export type PlanInput = { collateral: string; amount: number; borrow?: number; market?: Hex };

/** Plans a borrow: where liquidation would start, what it costs, and how much room a fall in price leaves. */
export async function planPosition(client: Reader, input: PlanInput, network: string, listed: ListedStock[] = STOCK_MARKETS): Promise<PositionPlan> {
  const symbol = input.collateral.toUpperCase();
  const candidates = input.market ? [input.market] : listed.filter((m) => m.symbol === symbol).map((m) => m.id);
  if (!candidates.length) throw new Error(`No listed market for ${input.collateral}. Supported: ${[...new Set(listed.map((m) => m.symbol))].join(", ")}`);
  const markets = (await readMarkets(client, candidates, undefined, listed)).filter((m): m is MarketRead & { priceUsdg: number } => m.priceUsdg !== null);
  if (!markets.length) throw new Error(input.market ? "That market id is not a Morpho market, or its oracle cannot be read" : "The oracle price of this market cannot be read right now");
  // The market with the most USDG left to lend, preferring one that can cover the borrow.
  const need = input.borrow ?? 0;
  markets.sort((a, b) => Number(b.availableLiquidityUsdg >= need) - Number(a.availableLiquidityUsdg >= need) || b.availableLiquidityUsdg - a.availableLiquidityUsdg);
  const m = markets[0];

  const value = input.amount * m.priceUsdg;
  const maxBorrow = value * m.lltv;
  const borrow = input.borrow && input.borrow > 0 ? input.borrow : null;
  const apy = m.borrowApyPercent / 100;
  const warnings = marketWarnings(m);
  if (borrow !== null && borrow > maxBorrow) warnings.push(`Borrowing ${round(borrow)} USDG is above the ${round(maxBorrow)} USDG this collateral allows; Morpho would refuse it.`);
  if (borrow !== null && borrow > m.availableLiquidityUsdg) warnings.push(`The market has only ${round(m.availableLiquidityUsdg)} USDG available to borrow right now.`);

  return {
    network,
    protocol: "Morpho Blue",
    market: view(m),
    collateralAmount: input.amount,
    collateralValueUsdg: round(value),
    maxBorrowUsdg: round(maxBorrow),
    borrow:
      borrow === null
        ? null
        : {
            amountUsdg: round(borrow),
            ltvPercent: pct(borrow / value),
            liquidationPriceUsdg: round(borrow / (input.amount * m.lltv), 4),
            dropToLiquidationPercent: pct(Math.max(0, 1 - borrow / maxBorrow)),
            interestPerMonthUsdg: round(borrow * ((1 + apy) ** (1 / 12) - 1), 4),
            interestPerYearUsdg: round(borrow * apy, 4),
            fitsAvailableLiquidity: borrow <= m.availableLiquidityUsdg,
          },
    stress: [10, 20, 30, 40, 50].map((d) => {
      const price = m.priceUsdg * (1 - d / 100);
      const ltv = borrow === null ? null : borrow / (input.amount * price);
      return { dropPercent: d, priceUsdg: round(price, 4), ltvPercent: ltv === null ? null : pct(ltv), liquidated: ltv !== null && ltv >= m.lltv };
    }),
    buffers: [20, 30, 40, 50].map((d) => ({ survivesDropPercent: d, maxBorrowUsdg: round(maxBorrow * (1 - d / 100)) })),
    otherMarkets: markets.slice(1).map((o) => ({ id: o.id, lltv: o.lltv, availableLiquidityUsdg: round(o.availableLiquidityUsdg), borrowApyPercent: o.borrowApyPercent })),
    warnings,
    steps: [
      `Supply ${input.amount} ${m.collateral.symbol} as collateral in market ${m.id.slice(0, 10)}… on Morpho, then borrow USDG against it.`,
      "Interest accrues every second at a rate that moves with how much of the market is lent out.",
      `If the loan reaches ${pct(m.lltv)}% of the collateral's value, anyone can liquidate it: they repay debt and take collateral worth ${m.liquidationPenaltyPercent}% more.`,
      "To close: repay the USDG debt with interest, then withdraw the collateral.",
    ],
  };
}

export interface BorrowPosition {
  market: MarketView;
  collateralAmount: number;
  collateralValueUsdg: number;
  debtUsdg: number;
  ltvPercent: number;
  liquidationPriceUsdg: number | null;
  dropToLiquidationPercent: number | null;
  /** How close the loan is to the liquidation limit: under 75%, 75 to 90%, 90 to 100%, or past it. */
  status: "safe" | "watch" | "at_risk" | "liquidatable" | "no_debt" | "unknown";
  warnings: string[];
}

/** Markets where an address ever supplied collateral, from Morpho's logs, read in spans the RPC accepts. */
export async function collateralMarkets(client: Reader, owner: Address): Promise<Hex[]> {
  const latest = await client.getBlockNumber();
  const spans: [bigint, bigint][] = [];
  for (let from = BigInt(0); from <= latest; from += LOG_SPAN) spans.push([from, from + LOG_SPAN - BigInt(1) < latest ? from + LOG_SPAN - BigInt(1) : latest]);
  // A few spans at a time, so the public RPC does not turn the burst away.
  const ids = new Set<Hex>();
  for (let i = 0; i < spans.length; i += 4) {
    const logs = await Promise.all(spans.slice(i, i + 4).map(([fromBlock, toBlock]) => client.getLogs({ address: MORPHO_BLUE, event: SUPPLY_COLLATERAL, args: { onBehalf: owner }, fromBlock, toBlock })));
    for (const l of logs.flat()) ids.add((l.args.id as Hex).toLowerCase() as Hex);
  }
  return [...ids];
}

/** Every borrow position an address holds on Morpho Blue, with debt accrued to now. */
export async function checkPositions(client: Reader, address: Address, network: string, opts: { listed?: ListedStock[]; marketIds?: Hex[] } = {}) {
  // A watcher that already knows the markets skips the log scan, which is the slow part.
  const ids = opts.marketIds ?? (await collateralMarkets(client, address));
  const held = (await batch(client, ids.map((id) => ({ address: MORPHO_BLUE, abi: MORPHO, functionName: "position", args: [id, address] }))))
    .map((r, i) => ({ id: ids[i], position: r as readonly [bigint, bigint, bigint] | null }))
    .filter((h) => h.position && (h.position[1] > BigInt(0) || h.position[2] > BigInt(0)));
  const markets = new Map((await readMarkets(client, held.map((h) => h.id), undefined, opts.listed)).map((m) => [m.id, m]));
  const positions: BorrowPosition[] = [];
  for (const { id, position } of held) {
    const m = markets.get(id);
    if (!m || !position) continue;
    const [, borrowShares, collateral] = position;
    // Shares to assets with Morpho's virtual shares and assets, rounded up as Morpho does for debt.
    const debtUnits = (borrowShares * (m.totals.borrowAssets + BigInt(1)) + (m.totals.borrowShares + BigInt(1_000_000)) - BigInt(1)) / (m.totals.borrowShares + BigInt(1_000_000));
    const amount = Number(formatUnits(collateral, m.collateral.decimals));
    const debt = Number(formatUnits(debtUnits, m.loan.decimals));
    const warnings = marketWarnings(m);
    if (m.priceUsdg === null) {
      warnings.unshift("The oracle price cannot be read right now, so how close this loan is to liquidation is unknown.");
      positions.push({ market: view(m), collateralAmount: round(amount, 6), collateralValueUsdg: 0, debtUsdg: round(debt, 6), ltvPercent: 0, liquidationPriceUsdg: debt > 0 && amount > 0 ? round(debt / (amount * m.lltv), 4) : null, dropToLiquidationPercent: null, status: debt === 0 ? "no_debt" : "unknown", warnings });
      continue;
    }
    const value = amount * m.priceUsdg;
    const ltv = value > 0 ? debt / value : debt > 0 ? Infinity : 0;
    const used = m.lltv > 0 ? ltv / m.lltv : 0;
    const status: BorrowPosition["status"] = debt === 0 ? "no_debt" : used >= 1 ? "liquidatable" : used >= 0.9 ? "at_risk" : used >= 0.75 ? "watch" : "safe";
    if (status === "liquidatable") warnings.unshift("This loan is past the liquidation limit: anyone can liquidate it now.");
    positions.push({
      market: view(m),
      collateralAmount: round(amount, 6),
      collateralValueUsdg: round(value),
      debtUsdg: round(debt, 6),
      ltvPercent: Number.isFinite(ltv) ? pct(ltv) : 100,
      liquidationPriceUsdg: debt > 0 && amount > 0 ? round(debt / (amount * m.lltv), 4) : null,
      dropToLiquidationPercent: debt > 0 && value > 0 ? pct(Math.max(0, 1 - used)) : null,
      status,
      warnings,
    });
  }
  const order = { liquidatable: 0, at_risk: 1, unknown: 2, watch: 3, safe: 4, no_debt: 5 };
  positions.sort((a, b) => order[a.status] - order[b.status] || b.debtUsdg - a.debtUsdg);
  return {
    address,
    network,
    protocol: "Morpho Blue" as const,
    morpho: MORPHO_BLUE,
    marketsWithCollateralHistory: ids.length,
    positions,
    totals: { debtUsdg: round(positions.reduce((t, p) => t + p.debtUsdg, 0), 6), collateralValueUsdg: round(positions.reduce((t, p) => t + p.collateralValueUsdg, 0)) },
  };
}

export const parseMarketId = (v: unknown): Hex | null => (typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v) ? (v.toLowerCase() as Hex) : null);
export const parseOwner = (v: unknown): Address | null => (typeof v === "string" && isAddress(v, { strict: false }) ? getAddress(v) : null);
