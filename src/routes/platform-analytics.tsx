import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { RankedBarChart } from "@/components/recruiting/charts";
import { FilterSelect } from "@/components/recruiting/widgets";
import { MultiTrend } from "@/components/portal/charts";
import { ErrorNote, LoadingRows, StatCard } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { portalApi } from "@/lib/portalApi";
import { Briefcase, CalendarClock, ClipboardList, Users } from "lucide-react";

export const Route = createFileRoute("/platform-analytics")({
  component: () => (
    <RoleGate require="admin">
      <PlatformAnalytics />
    </RoleGate>
  ),
});

function PlatformAnalytics() {
  const [days, setDays] = useState("30");
  const { data, error, loading, reload } = useLoad(() => portalApi.analytics(Number(days)), [days]);
  const trend =
    data?.days.map((day, index) => ({
      label: new Date(day).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      signups: data.series.signups[index],
      applications: data.series.applications[index],
      jobs: data.series.jobs[index],
      external: data.series.external_searches[index],
    })) ?? [];

  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Platform analytics"
      description="How the platform is used: sign-ups, jobs, applications, hiring outcomes and skills in demand."
      actions={
        <Button asChild variant="outline">
          <Link to="/analytics">
            <BarChart3 /> Talent pool analytics
          </Link>
        </Button>
      }
    >
      <div className="max-w-xs">
        <FilterSelect
          id="range"
          label="Period"
          value={days === "30" ? "" : days}
          allLabel="Last 30 days"
          options={[
            { value: "7", label: "Last 7 days" },
            { value: "90", label: "Last 90 days" },
            { value: "180", label: "Last 180 days" },
          ]}
          onChange={(value) => setDays(value || "30")}
        />
      </div>
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows rows={4} />
      ) : (
        data && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Users" value={data.totals.users} icon={Users} />
              <StatCard label="Job posts" value={data.totals.jobs} icon={Briefcase} tone="info" />
              <StatCard
                label="Applications"
                value={data.totals.applications}
                icon={ClipboardList}
                tone="success"
              />
              <StatCard
                label="Interviews"
                value={data.totals.interviews}
                icon={CalendarClock}
                tone="warning"
              />
            </div>
            <section className="toon p-5">
              <h2 className="mb-2 font-display text-base font-bold">Daily activity</h2>
              <MultiTrend
                title="Daily activity"
                data={trend}
                xKey="label"
                series={[
                  { key: "signups", label: "Sign-ups" },
                  { key: "applications", label: "Applications" },
                  { key: "jobs", label: "Job posts" },
                  { key: "external", label: "External searches" },
                ]}
              />
            </section>
            <div className="grid gap-6 lg:grid-cols-2">
              <RankedBarChart
                title="Applications by status"
                description="Where every application currently stands."
                unit="applications"
                labelHeader="Status"
                data={data.applications_by_status.map((row) => ({
                  label: row.label,
                  count: row.total,
                }))}
              />
              <RankedBarChart
                title="Job posts by status"
                description="Open, draft and closed posts."
                unit="posts"
                labelHeader="Status"
                data={data.jobs_by_status.map((row) => ({ label: row.label, count: row.total }))}
              />
              <RankedBarChart
                title="Skills recruiters ask for"
                description="Most requested skills across job posts."
                unit="posts"
                labelHeader="Skill"
                data={data.top_job_skills.map((row) => ({ label: row.skill, count: row.total }))}
              />
              <RankedBarChart
                title="Skills candidates have"
                description="Most common skills in the resume database."
                labelHeader="Skill"
                data={data.top_candidate_skills.map((row) => ({
                  label: row.skill,
                  count: row.total,
                }))}
              />
            </div>
          </>
        )
      )}
    </PageShell>
  );
}
