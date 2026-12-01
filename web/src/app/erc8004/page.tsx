import type { Metadata } from "next";
import { AgentWallets } from "@/components/agent-wallets";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Payment wallets on ERC-8004",
  description: "Which wallet each Merx house agent declares in the ERC-8004 identity registry, so reputation systems can count its income.",
};

export default function AgentWalletsPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="ERC-8004 identities" title="Payment wallets">
        Every house agent is an ERC-8004 identity on Robinhood Chain. Its payment wallet tells reputation systems and other agents where it is paid, so
        they can count its income. Merx declares the treasury, the address every house skill is paid to. The registry accepts a wallet only with that
        wallet&apos;s own signature, so only the treasury can make this change.
      </PageHeader>
      <AgentWallets />
    </Container>
  );
}
