import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, EyeOff, ShieldAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { JobsTable } from "@/components/portal/JobsTable";
import { ErrorNote, LoadingRows, Pager } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { portalApi, type JobReport } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin-jobs")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } =>
    search.tab === "reports" ? { tab: "reports" } : {},
  component: () => (
    <RoleGate require="admin">
      <AdminJobs />
    </RoleGate>
  ),
});

function AdminJobs() {
  const { tab = "jobs" } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Manage jobs"
      description="Every recruitment post on the platform. Close, hide, edit or delete posts and review reports from candidates."
    >
      <div
        role="tablist"
        aria-label="Job management"
        className="inline-flex rounded-full border border-border bg-card p-1"
      >
        {[
          ["jobs", "All job posts"],
          ["reports", "Reported posts"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() =>
              void navigate({
                to: "/admin-jobs",
                search: value === "reports" ? { tab: "reports" } : {},
              })
            }
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
              tab === value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "reports" ? <Reports /> : <JobsTable scope="all" />}
    </PageShell>
  );
}

function Reports() {
  const [status, setStatus] = useState("open");
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.reports({ status, page }),
    [status, page],
  );

  const act = async (report: JobReport, next: JobReport["status"], hide = false) => {
    try {
      await portalApi.updateReport(report.id, { status: next, hide_job: hide });
      toast.success(
        hide
          ? "Report resolved and the post hidden"
          : next === "dismissed"
            ? "Report dismissed"
            : "Report resolved",
      );
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the report."));
    }
  };

  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <FilterSelect
          id="report-status"
          label="Status"
          value={status}
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Resolved" },
            { value: "dismissed", label: "Dismissed" },
          ]}
          onChange={(value) => {
            setPage(1);
            setStatus(value);
          }}
        />
      </div>
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" />}
          title="No reports"
          message="Candidates can report inappropriate posts from the job details."
        />
      ) : (
        data && (
          <>
            <ul className="space-y-3">
              {data.results.map((report) => (
                <li key={report.id} className="toon space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">
                      {report.job_title} · {report.company}
                    </p>
                    <div className="flex gap-1">
                      {report.job_hidden && (
                        <Badge variant="destructive">
                          <EyeOff className="h-3 w-3" /> Post hidden
                        </Badge>
                      )}
                      <Badge variant={report.status === "open" ? "warning" : "outline"}>
                        {report.status}
                      </Badge>
                    </div>
                  </div>
                  <blockquote className="border-l-2 border-border pl-3 text-sm text-muted-foreground">
                    {report.reason}
                  </blockquote>
                  <p className="text-xs text-muted-foreground">
                    Reported by {report.reporter_name || "a deleted user"} ·{" "}
                    {relativeTime(report.created_at)}
                  </p>
                  {report.status === "open" && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void act(report, "resolved", true)}
                      >
                        <EyeOff /> Hide post and resolve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void act(report, "resolved")}
                      >
                        <CheckCircle2 /> Resolve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void act(report, "dismissed")}
                      >
                        <XCircle /> Dismiss
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}
    </div>
  );
}
