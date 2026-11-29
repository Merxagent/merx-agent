import type { Metadata } from "next";
import { MyPayments } from "@/components/my-payments";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "My payments",
  description: "Calls you paid for on Merx Agent, each with its settlement transaction.",
};

export default function PaymentsPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="My payments" title="Every call you paid for">
        Each row links to its settlement transaction, so you can check the amount and the recipient yourself.
      </PageHeader>
      <div className="mt-10">
        <MyPayments />
      </div>
    </Container>
  );
}
