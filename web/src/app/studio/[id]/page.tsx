import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudioBuilder } from "@/components/studio-builder";
import { Container, PageHeader } from "@/components/ui";
import { SITE_URL } from "@/lib/site";
import { loadStudioAgent, STUDIO_RUNS_PER_DAY } from "@/lib/studio-server";
import { studioPalette } from "../palette";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: PageProps<"/studio/[id]">): Promise<Metadata> {
  const agent = await loadStudioAgent((await props.params).id);
  return agent ? { title: `${agent.name} · Studio`, description: agent.description || "An agent built in Merx Studio." } : { title: "Studio" };
}

export default async function StudioAgentPage(props: PageProps<"/studio/[id]">) {
  const { id } = await props.params;
  const agent = await loadStudioAgent(id);
  if (!agent) notFound();
  const { id: savedId, createdAt, ...draft } = agent;
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow={`Built in Merx Studio · ${new Date(createdAt).toISOString().slice(0, 10)}`} title={agent.name}>
        {agent.description || "An agent built from the market's live skills."} Test it, change it and save your own copy, or export it and
        sell it.
      </PageHeader>
      <div className="mt-10">
        <StudioBuilder skills={studioPalette()} siteUrl={SITE_URL} initial={draft} savedId={savedId} runsPerDay={STUDIO_RUNS_PER_DAY} />
      </div>
    </Container>
  );
}
