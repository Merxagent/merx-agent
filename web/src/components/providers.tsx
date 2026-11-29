"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { darkTheme, lightTheme, RainbowKitProvider, type DisclaimerComponent } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { ROBINHOOD } from "@merxagent/sdk";
import { createWagmiConfig } from "@/lib/wagmi";

const FONT = "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif";

type ThemeVars = ReturnType<typeof darkTheme>;

// The connect modal uses the site's own tokens so it reads as part of Merx Agent in both themes.
function brand(base: ThemeVars, colors: Partial<ThemeVars["colors"]>): ThemeVars {
  return { ...base, colors: { ...base.colors, ...colors }, fonts: { body: FONT } };
}

const DARK = brand(darkTheme({ accentColor: "#ffc940", accentColorForeground: "#11160a", borderRadius: "medium", overlayBlur: "small" }), {
  modalBackground: "#0d0f12",
  modalBorder: "#2b3139",
  generalBorder: "#1d2126",
  actionButtonSecondaryBackground: "#14171b",
  profileForeground: "#0d0f12",
});

const LIGHT = brand(lightTheme({ accentColor: "#a87a12", accentColorForeground: "#ffffff", borderRadius: "medium", overlayBlur: "small" }), {
  modalBackground: "#ffffff",
  modalBorder: "#cbd0c7",
  generalBorder: "#e2e5df",
});

const Disclaimer: DisclaimerComponent = ({ Text, Link }) => (
  <Text>
    Merx Agent never holds your funds. You are responsible for every signature and payment you approve in your wallet. See the{" "}
    <Link href="/terms">Terms</Link>.
  </Text>
);

/** Follows the site's data-theme attribute, which the theme toggle flips. */
function useSiteTheme(): "dark" | "light" {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setTheme(root.getAttribute("data-theme") === "light" ? "light" : "dark");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export function Providers({ children }: { children: ReactNode }) {
  const [config] = useState(createWagmiConfig);
  const [queryClient] = useState(() => new QueryClient());
  const theme = useSiteTheme();
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          theme={theme === "light" ? LIGHT : DARK}
          initialChain={ROBINHOOD.chain}
          appInfo={{ appName: "Merx Agent", disclaimer: Disclaimer }}
          modalSize="wide"
        >
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
