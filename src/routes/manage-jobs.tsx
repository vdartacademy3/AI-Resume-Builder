import { createFileRoute, Link } from "@tanstack/react-router";
import { SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { JobsTable } from "@/components/portal/JobsTable";

export const Route = createFileRoute("/manage-jobs")({
  validateSearch: (search: Record<string, unknown>): { status?: string; job?: string } => ({
    ...(typeof search.status === "string" && search.status ? { status: search.status } : {}),
    ...(typeof search.job === "string" || typeof search.job === "number"
      ? { job: String(search.job) }
      : {}),
  }),
  component: () => (
    <RoleGate require="recruiter">
      <ManageJobs />
    </RoleGate>
  ),
});

function ManageJobs() {
  const { status, job } = Route.useSearch();
  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Manage jobs"
      description="Edit, publish, close or delete your recruitment posts and open their applicants."
      actions={
        <Button asChild>
          <Link to="/post-job" search={{ id: undefined }}>
            <SquarePlus /> Post a job
          </Link>
        </Button>
      }
    >
      <JobsTable scope="mine" initialStatus={status ?? ""} highlight={job} key={status ?? ""} />
    </PageShell>
  );
}
