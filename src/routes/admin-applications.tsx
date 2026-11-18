import { createFileRoute } from "@tanstack/react-router";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ApplicationsBoard } from "@/components/portal/ApplicationsBoard";

export const Route = createFileRoute("/admin-applications")({
  validateSearch: (search: Record<string, unknown>): { job?: string; status?: string } => ({
    ...(typeof search.job === "string" || typeof search.job === "number"
      ? { job: String(search.job) }
      : {}),
    ...(typeof search.status === "string" && search.status ? { status: search.status } : {}),
  }),
  component: () => (
    <RoleGate require="admin">
      <AdminApplications />
    </RoleGate>
  ),
});

function AdminApplications() {
  const { job, status } = Route.useSearch();
  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Applications"
      description="Every application on the platform. Administrators can review and update any of them."
    >
      <ApplicationsBoard
        key={`${job}-${status}`}
        scope="admin"
        initialJob={job ?? ""}
        initialStatus={status ?? ""}
      />
    </PageShell>
  );
}
