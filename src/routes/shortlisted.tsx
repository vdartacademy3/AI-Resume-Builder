import { createFileRoute, Link } from "@tanstack/react-router";
import { WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ApplicationsBoard } from "@/components/portal/ApplicationsBoard";

export const Route = createFileRoute("/shortlisted")({
  component: () => (
    <RoleGate require="recruiter">
      <Shortlisted />
    </RoleGate>
  ),
});

const STAGES = [
  { value: "shortlisted", label: "Shortlisted" },
  { value: "interview", label: "Interview" },
  { value: "offered", label: "Offered" },
  { value: "hired", label: "Hired" },
];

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
