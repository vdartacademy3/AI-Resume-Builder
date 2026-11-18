import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  FileStack,
  Gauge,
  RotateCcw,
  Star,
  WandSparkles,
} from "lucide-react";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ColumnChart, RankedBarChart, TrendChart } from "@/components/recruiting/charts";
import { EmptyState, FilterSelect, StatTile, StatusBadge } from "@/components/recruiting/widgets";
import { formatDate } from "@/components/recruiting/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { recruitingApi, type AnalyticsData, type AnalyticsFilters } from "@/lib/recruitingApi";

export const Route = createFileRoute("/analytics")({
  component: () => (
    <RoleGate require="recruiter">
      <AnalyticsPage />
    </RoleGate>
  ),
});

function AnalyticsPage() {
  const [filters, setFilters] = useState<AnalyticsFilters>({});
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    recruitingApi
      .analytics(filters)
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => active && setError(getApiErrorMessage(err, "Could not load analytics.")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [filters]);

  const set = (key: keyof AnalyticsFilters) => (value: string) =>
    setFilters((current) => ({ ...current, [key]: value || undefined }));
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <PageShell
      eyebrow="Recruiting"
      title="Analytics dashboard"
      description="Understand the talent pool at a glance: qualifications, skills, experience, locations, match scores and pipeline status."
    >
      {/* Filters sit in one row above every chart and apply to all of them. */}
      <section className="toon p-4" aria-label="Dashboard filters">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] lg:items-end">
          <div className="space-y-1.5">
            <label htmlFor="filter-date" className="text-xs font-medium text-muted-foreground">
              Uploaded on
            </label>
            <Input
              id="filter-date"
              type="date"
              value={filters.date ?? ""}
              onChange={(event) => set("date")(event.target.value)}
            />
          </div>
          <FilterSelect
            id="filter-qualification"
            label="Qualification"
            value={filters.qualification ?? ""}
            options={(data?.filters.qualifications ?? []).map((q) => ({ value: q, label: q }))}
            onChange={set("qualification")}
          />
          <FilterSelect
            id="filter-skill"
            label="Skill"
            value={filters.skill ?? ""}
            options={(data?.filters.skills ?? []).map((s) => ({ value: s, label: s }))}
            onChange={set("skill")}
          />
          <FilterSelect
            id="filter-run"
            label="Screening (for scores)"
            value={filters.run ?? ""}
            allLabel="Latest screening"
            options={(data?.filters.runs ?? []).map((r) => ({
              value: String(r.id),
              label: `${r.job_title || "Untitled"} · ${formatDate(r.created_at)}`,
            }))}
            onChange={set("run")}
          />
          <FilterSelect
            id="filter-score"
            label="Score range"
            value={filters.score_bucket ?? ""}
            options={(data?.filters.score_buckets ?? []).map((b) => ({ value: b, label: `${b}%` }))}
            onChange={set("score_bucket")}
          />
          <Button variant="outline" onClick={() => setFilters({})} disabled={!hasFilters}>
            <RotateCcw />
            Reset
          </Button>
        </div>
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={`c${index}`} className="h-80 sm:col-span-2" />
          ))}
        </div>
      ) : data.kpis.total_resumes === 0 ? (
        <div className="toon p-6">
          <EmptyState
            icon={<BarChart3 className="h-5 w-5" />}
            title="No data yet"
            message="Upload resumes to the talent pool and run a screening to see analytics here."
          />
        </div>
      ) : (
        <div
          className={
            loading ? "space-y-6 opacity-60 transition-opacity" : "space-y-6 transition-opacity"
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="Resumes in the pool"
              value={data.kpis.total_resumes.toLocaleString()}
              hint={
                hasFilters
                  ? `${data.kpis.filtered_resumes} match the filters`
                  : `${data.kpis.new_last_7_days} added in the last 7 days`
              }
              icon={<FileStack className="h-5 w-5" />}
            />
            <StatTile
              label="Shortlisted"
              value={data.kpis.shortlisted.toLocaleString()}
              hint="Across all screenings"
              icon={<Star className="h-5 w-5" />}
            />
            <StatTile
              label="Mean match score"
              value={data.kpis.mean_score === null ? "-" : `${data.kpis.mean_score}%`}
              hint={
                data.run
                  ? `For "${data.run.job_title || "Untitled"}"`
                  : "Run a screening to score candidates"
              }
              icon={<Gauge className="h-5 w-5" />}
            />
            <StatTile
              label="Screenings run"
              value={data.kpis.screening_runs.toLocaleString()}
              hint="Job descriptions analysed"
              icon={<WandSparkles className="h-5 w-5" />}
            />
          </div>

          <section className="toon p-4 sm:p-5" aria-labelledby="pipeline-heading">
            <h3 id="pipeline-heading" className="font-display text-base font-bold">
              Pipeline status
            </h3>
            <p className="text-xs text-muted-foreground">
              Candidates by their current application status
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              {data.statuses.map((status) => (
                <div
                  key={status.key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5"
                >
                  <StatusBadge status={status.key} label={status.label} />
                  <span className="font-display text-xl font-bold tabular-nums">
                    {status.count}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <ColumnChart
              title="Match score distribution"
              description={
                data.run
                  ? `Candidates per score range for "${data.run.job_title || "Untitled"}"`
                  : "Run a screening to see score ranges"
              }
              data={data.scores}
              labelHeader="Score range (%)"
            />
            <RankedBarChart
              title="Top skills"
              description="Most common skills across the filtered candidates"
              data={data.skills}
              labelHeader="Skill"
            />
            <ColumnChart
              title="Qualifications"
              description="Highest qualification detected on each resume"
              data={data.qualifications}
              labelHeader="Qualification"
            />
            <ColumnChart
              title="Experience"
              description="Candidates by years of experience"
              data={data.experience}
              labelHeader="Years"
            />
            <RankedBarChart
              title="Top locations"
              description="Where candidates are based (from their resumes)"
              data={data.locations}
              labelHeader="Location"
            />
            <TrendChart
              title="Uploads over the last 30 days"
              description="New resumes added to the pool per day"
              data={data.uploads}
            />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            Figures are computed live from the database. Each chart offers a table view.
          </p>
        </div>
      )}
    </PageShell>
  );
}
