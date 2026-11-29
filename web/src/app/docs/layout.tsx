import type { ReactNode } from "react";
import { Container } from "@/components/ui";
import { DocsNav } from "./docs-nav";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <Container className="pt-12 sm:pt-16">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-14">
        <DocsNav />
        <div className="min-w-0 pb-10">{children}</div>
      </div>
    </Container>
  );
}
