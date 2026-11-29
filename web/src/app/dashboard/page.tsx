import type { Metadata } from "next";
import { Suspense } from "react";
import { SellerDashboard } from "@/components/seller-dashboard";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Seller dashboard",
  description: "Revenue, paid calls and buyers for every skill paid to your wallet, each sale backed by its settlement transaction.",
};

export default function DashboardPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Seller dashboard" title="What your skills earn">
        Every sale here is a settled USDG payment to your wallet, checked on-chain. Nothing is estimated: revenue, calls and buyers come from
        the transactions themselves.
      </PageHeader>
      <div className="mt-10">
        <Suspense fallback={<div className="h-[420px] animate-pulse rounded-2xl border border-line bg-surface" />}>
          <SellerDashboard />
        </Suspense>
      </div>
    </Container>
  );
}
