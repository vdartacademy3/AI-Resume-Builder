import { createFileRoute } from "@tanstack/react-router";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ApplicationsBoard } from "@/components/portal/ApplicationsBoard";

export const Route = createFileRoute("/applications")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { job?: string; status?: string; eligible?: string } => ({
    ...(typeof search.job === "string" || typeof search.job === "number"
      ? { job: String(search.job) }
      : {}),
    ...(typeof search.status === "string" && search.status ? { status: search.status } : {}),
    ...(search.eligible === "1" || search.eligible === 1 ? { eligible: "1" } : {}),
  }),
  component: () => (
    <RoleGate require="recruiter">
      <Applications />
    </RoleGate>
  ),
});

function Applications() {
  const { job, status, eligible } = Route.useSearch();
  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Applications"
      description="Everyone who applied to your posts, ranked by an explainable match score. Review, shortlist, reject or schedule interviews."
    >
      <ApplicationsBoard
        key={`${job}-${status}-${eligible}`}
        scope="recruiter"
        initialJob={job ?? ""}
        initialStatus={status ?? ""}
        initialEligible={eligible === "1"}
      />
    </PageShell>
  );
}
