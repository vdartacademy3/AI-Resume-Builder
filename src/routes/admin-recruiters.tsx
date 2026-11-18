import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { AdminUsers } from "@/components/portal/AdminUsers";

export const Route = createFileRoute("/admin-recruiters")({
  validateSearch: (search: Record<string, unknown>): { status?: string } =>
    typeof search.status === "string" && search.status ? { status: search.status } : {},
  component: () => (
    <RoleGate require="admin">
      <AdminRecruiters />
    </RoleGate>
  ),
});

function AdminRecruiters() {
  const { status } = Route.useSearch();
  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Manage recruiters"
      description="Approve new recruiters, withdraw access, activate, deactivate or delete recruiter accounts."
      actions={
        <Button asChild variant="outline">
          <Link to="/admin-settings">Approval settings</Link>
        </Button>
      }
    >
      <AdminUsers key={status ?? ""} kind="recruiter" initialStatus={status ?? ""} />
    </PageShell>
  );
}
