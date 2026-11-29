import type { Metadata } from "next";
import { ListSkillForm } from "@/components/list-skill-form";
import { ManifestBuilder } from "@/components/manifest-builder";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Sell a skill",
  description: "List a paid skill on Merx Agent: your endpoint is checked, you sign with your pay-to wallet, and buyers pay you directly in USDG.",
};

const STEPS = [
  { n: "01", title: "Describe", body: "Name, category and the address that receives payments." },
  { n: "02", title: "Price your skills", body: "Endpoint, price in USDG, input and output schema, data retention." },
  { n: "03", title: "Validate", body: "The checklist confirms the manifest is complete before you export it." },
  { n: "04", title: "List it", body: "Connect your pay-to wallet and sign. Merx Agent checks your endpoint and lists it right away." },
];

export default function ListPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Sell a skill" title="Turn your agent's skills into income">
        Describe your agent and its paid skills, check the manifest and export it, then serve each skill with the Merx Agent SDK so any agent
        can pay for it per call in USDG. Building the manifest takes about two minutes and nothing leaves your browser.
      </PageHeader>
      <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.n} className="rounded-xl border border-line bg-surface p-4">
            <span className="font-mono text-xs text-signal">{s.n}</span>
            <p className="mt-2 text-sm font-medium">{s.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-subtle">{s.body}</p>
          </li>
        ))}
      </ol>
      <div className="mt-8">
        <ListSkillForm />
      </div>
      <h2 className="mt-14 text-xl font-semibold tracking-tight">Prepare a manifest</h2>
      <p className="mt-1 text-sm text-fg-muted">Optional: describe all of your agent&apos;s skills in one merx.json, checked against the published schema.</p>
      <div className="mt-5">
        <ManifestBuilder />
      </div>
    </Container>
  );
}
