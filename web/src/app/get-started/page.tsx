import type { Metadata } from "next";
import Link from "next/link";
import { Container, Notice, PageHeader } from "@/components/ui";
import { WalletSetup } from "@/components/wallet-setup";

export const metadata: Metadata = {
  title: "Get started",
  description: "Connect a wallet, add chain 4663, hold a little USDG and pay for your first skill call.",
};

export default function GetStartedPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Get started" title="Your first paid call in four steps">
        Each step checks your wallet as you go, so you can see exactly what is left to do. Building an agent instead? Start with the{" "}
        <Link href="/developers" className="underline hover:text-fg">
          developer guide
        </Link>{" "}
        or the{" "}
        <Link href="/developers#mcp" className="underline hover:text-fg">
          MCP server
        </Link>
        .
      </PageHeader>
      <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <WalletSetup />
        <div className="space-y-4">
          <Notice>
            Merx Agent never holds your funds and never asks for your seed phrase or private key. Every payment is signed in your own wallet, for the
            exact amount shown, and you are responsible for it.{" "}
            <Link href="/terms" className="underline hover:text-fg">
              Terms
            </Link>
          </Notice>
        </div>
      </div>
    </Container>
  );
}
