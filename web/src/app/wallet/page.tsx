import type { Metadata } from "next";
import { PolicyStudio } from "@/components/policy-studio";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Spending policies",
  description: "Design the spending limits for an agent wallet and see which calls they allow or block.",
};

export default function WalletPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Spending policies" title="Give your agent a budget, not a blank check">
        Set per-call and daily caps, an agent allowlist and an expiry date. Enter how often your agent calls each skill, see what the
        policy allows and blocks at real prices, then copy the policy into your agent.
      </PageHeader>
      <div className="mt-10">
        <PolicyStudio />
      </div>
    </Container>
  );
}
