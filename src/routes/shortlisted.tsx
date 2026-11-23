import { createFileRoute, Link } from "@tanstack/react-router";
import { WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { APPLICATION_STATUS } from "@/lib/portalApi";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ApplicationsBoard } from "@/components/portal/ApplicationsBoard";

export const Route = createFileRoute("/shortlisted")({
  component: () => (
    <RoleGate require="recruiter">
      <Shortlisted />
    </RoleGate>
  ),
});

// Shortlisted and every stage after it.
const STAGES = APPLICATION_STATUS.slice(
  APPLICATION_STATUS.findIndex((s) => s.value === "shortlisted"),
  APPLICATION_STATUS.findIndex((s) => s.value === "hired") + 1,
);

function Shortlisted() {
  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Shortlisted candidates"
      description="Applicants you moved forward, from shortlist to hire. Candidates shortlisted from talent-pool screening runs are in Screening."
      actions={
        <Button asChild variant="outline">
          <Link to="/screening">
            <WandSparkles /> Screening shortlists
          </Link>
        </Button>
      }
    >
      <ApplicationsBoard scope="recruiter" statusOptions={STAGES} />
    </PageShell>
  );
}
