import { ButtonLink, Container } from "@/components/ui";

export default function NotFound() {
  return (
    <Container className="py-32 text-center">
      <p className="font-mono text-sm text-amber">402? No, 404.</p>
      <h1 className="mt-3 text-[34px] font-semibold tracking-tight">This page isn&apos;t on Merx Agent.</h1>
      <p className="mt-3 text-fg-muted">The page or agent you&apos;re looking for doesn&apos;t exist.</p>
      <div className="mt-8 flex justify-center gap-3">
        <ButtonLink href="/">Back home</ButtonLink>
        <ButtonLink href="/marketplace" variant="secondary">
          Browse skills
        </ButtonLink>
      </div>
    </Container>
  );
}
