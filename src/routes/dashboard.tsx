import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { AdminHome, CandidateHome, RecruiterHome } from "@/components/portal/Dashboards";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { useAuth } from "@/lib/auth";
import { portalApi } from "@/lib/portalApi";

export const Route = createFileRoute("/dashboard")({
  component: DashboardRoute,
});

const COPY = {
  admin: {
    eyebrow: "Admin Portal",
    title: "Platform overview",
    description: "Everything happening across candidates, recruiters, jobs and integrations.",
  },
  recruiter: {
    eyebrow: "Recruiter Portal",
    title: "Recruitment dashboard",
    description: "Your posts, applicants, shortlists and interviews at a glance.",
  },
  candidate: {
    eyebrow: "Candidate Portal",
    title: "Your job search",
    description: "Track applications, interviews and jobs that match you.",
  },
} as const;

function DashboardRoute() {
  return (
    <RoleGate require="authenticated">
      <Dashboard />
    </RoleGate>
  );
}

function Dashboard() {
  const { role, username } = useAuth();
  const { data, error, loading, reload } = useLoad(() => portalApi.dashboard(), [role]);
  const copy = COPY[(data?.role ?? role ?? "candidate") as keyof typeof COPY];
  return (
    <PageShell
      eyebrow={copy.eyebrow}
      title={username ? `${copy.title}` : copy.title}
      description={copy.description}
      actions={
        <Button variant="outline" onClick={() => void reload()} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : undefined} /> Refresh
        </Button>
      }
    >
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {!data && loading && <LoadingRows rows={5} />}
      {data?.role === "admin" && <AdminHome data={data} />}
      {data?.role === "recruiter" && <RecruiterHome data={data} />}
      {data?.role === "candidate" && <CandidateHome data={data} />}
    </PageShell>
  );
}
