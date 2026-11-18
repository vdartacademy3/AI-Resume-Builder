import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarClock, CalendarDays, CheckCircle2, XCircle } from "lucide-react";
import { RescheduleButton } from "@/components/portal/ApplicationsBoard";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows, Pager } from "@/components/portal/ui";
import { formatDateTime, useLoad } from "@/components/portal/hooks";
import { portalApi, type Interview } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/interviews")({
  component: () => (
    <RoleGate require="recruiter">
      <Interviews />
    </RoleGate>
  ),
});

const TABS = [
  { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past and cancelled" },
  { value: "", label: "All" },
];

function Interviews() {
  const [when, setWhen] = useState("upcoming");
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.interviews({ when, page }),
    [when, page],
  );

  const change = async (interview: Interview, status: Interview["status"]) => {
    try {
      await portalApi.updateInterview(interview.id, { status });
      toast.success(
        status === "cancelled"
          ? "Interview cancelled. The candidate was notified."
          : "Marked as completed",
      );
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update."));
    }
  };

  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Interviews"
      description="Interviews scheduled with applicants to your posts. Schedule new ones from an application."
      actions={
        <Button asChild variant="outline">
          <Link to="/applications">Go to applications</Link>
        </Button>
      }
    >
      <div
        role="tablist"
        aria-label="Interview filter"
        className="inline-flex rounded-full border border-border bg-card p-1"
      >
        {TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={when === tab.value}
            onClick={() => {
              setPage(1);
              setWhen(tab.value);
            }}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
              when === tab.value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" />}
          title="No interviews here"
          message="Open an application and choose Schedule interview. The candidate is notified straight away."
        />
      ) : (
        data && (
          <>
            <ul className="space-y-3">
              {data.results.map((interview) => (
                <li
                  key={interview.id}
                  className="toon flex flex-wrap items-center justify-between gap-4 p-4"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      <span className="text-[0.6rem] font-semibold uppercase">
                        {new Date(interview.scheduled_at).toLocaleDateString(undefined, {
                          month: "short",
                        })}
                      </span>
                      <span className="text-base font-bold leading-none">
                        {new Date(interview.scheduled_at).getDate()}
                      </span>
                    </span>
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold">
                        {interview.candidate_name} · {interview.job_title}
                      </p>
                      <p className="text-muted-foreground">
                        {formatDateTime(interview.scheduled_at)} · {interview.mode_label} ·{" "}
                        {interview.duration_minutes} min
                      </p>
                      {interview.location && (
                        <p className="break-all text-xs text-muted-foreground">
                          {interview.location}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        interview.status === "scheduled"
                          ? "warning"
                          : interview.status === "completed"
                            ? "success"
                            : "outline"
                      }
                    >
                      {interview.status_label}
                    </Badge>
                    {interview.status === "scheduled" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void portalApi.interviewCalendar(interview.id)}
                        >
                          <CalendarDays /> Calendar
                        </Button>
                        <RescheduleButton interview={interview} onDone={() => void reload()} />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void change(interview, "completed")}
                        >
                          <CheckCircle2 /> Completed
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void change(interview, "cancelled")}
                        >
                          <XCircle /> Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}
    </PageShell>
  );
}
