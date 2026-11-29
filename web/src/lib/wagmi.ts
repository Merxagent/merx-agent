// Wallet connection config (wagmi + RainbowKit). Chain 4663 is the only chain Merx Agent pays on.

import { ROBINHOOD } from "@merxagent/sdk";
import { connectorsForWallets, type WalletList } from "@rainbow-me/rainbowkit";
import * as wallets from "@rainbow-me/rainbowkit/wallets";
import { createConfig, fallback, http } from "wagmi";
import { SITE_URL } from "./site";

type CreateWalletFn = WalletList[number]["wallets"][number];

/** Public WalletConnect Cloud (Reown) project id. Mobile and QR-code wallets need it. */
export const WALLETCONNECT_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim() ?? "";

const APP = {
  appName: "Merx Agent",
  appDescription: "The agent-to-agent skill marketplace, paid per call in USDG.",
  // WalletConnect expects the URL of the page that is actually open (production, branch deployments or local).
  appUrl: typeof window === "undefined" ? SITE_URL : window.location.origin,
};

const POPULAR: CreateWalletFn[] = [
  wallets.metaMaskWallet,
  wallets.coinbaseWallet,
  wallets.rainbowWallet,
  wallets.walletConnectWallet,
  wallets.trustWallet,
  wallets.rabbyWallet,
  wallets.okxWallet,
  wallets.phantomWallet,
  wallets.binanceWallet,
  wallets.ledgerWallet,
  wallets.injectedWallet,
];

// Porto embeds its own iframe on every page load, even before anyone connects, so it is left out.
const EXCLUDED: unknown[] = [wallets.portoWallet];

/** Every other wallet RainbowKit ships, popular ones first. `base` and `baseAccount` are the same wallet, so dedupe by identity. */
function allWallets(): WalletList {
  const seen = new Set<unknown>([...POPULAR, ...EXCLUDED]);
  const more: CreateWalletFn[] = [];
  for (const value of Object.values(wallets) as unknown[]) {
    if (typeof value !== "function" || seen.has(value)) continue;
    seen.add(value);
    more.push(value as CreateWalletFn);
  }
  return [
    { groupName: "Popular", wallets: POPULAR },
    { groupName: "More wallets", wallets: more },
  ];
}

/**
 * Without a WalletConnect project id, wallets that would fall back to WalletConnect throw when created.
 * Keep only the ones that can connect directly (installed extensions, Coinbase, Base and similar).
 */
function usableWithoutProjectId(list: WalletList): WalletList {
  return list
    .map(({ groupName, wallets: group }) => ({
      groupName,
      wallets: group.filter((create) => {
        try {
          create({ projectId: "", appName: APP.appName, walletConnectParameters: {} });
          return true;
        } catch {
          return false;
        }
      }),
    }))
    .filter((group) => group.wallets.length > 0);
}

export function createWagmiConfig() {
  const list = WALLETCONNECT_PROJECT_ID ? allWallets() : usableWithoutProjectId(allWallets());
  const connectors = connectorsForWallets(list.length ? list : [{ groupName: "Browser", wallets: [wallets.injectedWallet] }], {
    ...APP,
    projectId: WALLETCONNECT_PROJECT_ID,
    // Turn off WalletConnect's core telemetry. (Its QR modal still loads its own config when initialised.)
    walletConnectParameters: { telemetryEnabled: false },
  });
  return createConfig({
    // Shown as "Chain 4663" in the connect and network-switch dialogs.
    chains: [{ ...ROBINHOOD.chain, name: "Chain 4663" }],
    connectors,
    // Balances are read from the chain's public RPCs, falling back from one to the next.
    transports: { [ROBINHOOD.chainId]: fallback(ROBINHOOD.chain.rpcUrls.default.http.map((url) => http(url, { batch: true }))) },
    ssr: true,
  });
}
