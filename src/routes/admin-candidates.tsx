import { createFileRoute } from "@tanstack/react-router";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { AdminUsers } from "@/components/portal/AdminUsers";

export const Route = createFileRoute("/admin-candidates")({
  component: () => (
    <RoleGate require="admin">
      <PageShell
        eyebrow="Admin Portal"
        title="Manage candidates"
        description="View, activate, deactivate or delete candidate accounts. Deactivated users are signed out and cannot sign in."
      >
        <AdminUsers kind="candidate" />
      </PageShell>
    </RoleGate>
  ),
});
