import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarClock, CalendarPlus, ClipboardList, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect, ScoreMeter } from "@/components/recruiting/widgets";
import {
  ApplicationBadge,
  ConfirmDialog,
  ErrorNote,
  LoadingRows,
  Pager,
} from "@/components/portal/ui";
import { formatDateTime, relativeTime, useLoad } from "@/components/portal/hooks";
import {
  APPLICATION_STATUS,
  WITHDRAWABLE as WITHDRAWABLE_STAGES,
  portalApi,
  type Application,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";

export const Route = createFileRoute("/my-applications")({
  validateSearch: (search: Record<string, unknown>): { status?: string } =>
    typeof search.status === "string" && search.status ? { status: search.status } : {},
  component: () => (
    <RoleGate require="candidate">
      <MyApplications />
    </RoleGate>
  ),
});

const WITHDRAWABLE = new Set<string>(WITHDRAWABLE_STAGES);

function MyApplications() {
  const { status = "" } = Route.useSearch();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [withdrawing, setWithdrawing] = useState<Application | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.applications({ status, page }),
    [status, page],
  );
  const knownStatus = APPLICATION_STATUS.some((option) => option.value === status);

  return (
    <PageShell
      eyebrow="Candidate Portal"
      title="My applications"
      description="Every job you applied for, its current status and the full history."
      actions={
        <Button asChild>
          <Link to="/browse-jobs">Browse jobs</Link>
        </Button>
      }
    >
      <div className="max-w-xs">
        <FilterSelect
          id="app-status"
          label="Status"
          value={knownStatus || status === "" ? status : "__custom"}
          options={[
            ...APPLICATION_STATUS,
            ...(knownStatus || !status
              ? []
              : [{ value: "__custom", label: "Filtered from dashboard" }]),
          ]}
          onChange={(value) => {
            setPage(1);
            void navigate({
              to: "/my-applications",
              search: value && value !== "__custom" ? { status: value } : {},
            });
          }}
        />
      </div>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title={status ? "No applications with this status" : "You have not applied yet"}
          message="Find a job that fits you and apply with one of your resumes."
          action={
            <Button asChild>
              <Link to="/browse-jobs">Browse jobs</Link>
            </Button>
          }
        />
      ) : (
        data && (
          <>
            <ul className="space-y-4">
              {data.results.map((application) => (
                <li key={application.id}>
                  <ApplicationCard
                    application={application}
                    onWithdraw={() => setWithdrawing(application)}
                  />
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      <ConfirmDialog
        open={withdrawing !== null}
        onOpenChange={(open) => !open && setWithdrawing(null)}
        title="Withdraw this application?"
        description={`You will be removed from consideration for ${withdrawing?.job.title ?? "this job"}. Scheduled interviews are cancelled. You cannot reapply to the same post.`}
        confirmLabel="Withdraw"
        destructive
        onConfirm={async () => {
          if (!withdrawing) return;
          try {
            await portalApi.updateApplication(withdrawing.id, { status: "withdrawn" });
            toast.success("Application withdrawn");
            void reload();
          } catch (problem) {
            toast.error(getApiErrorMessage(problem, "Could not withdraw."));
          }
        }}
      />
    </PageShell>
  );
}

function ApplicationCard({
  application,
  onWithdraw,
}: {
  application: Application;
  onWithdraw: () => void;
}) {
  const upcoming = application.interviews.filter(
    (interview) =>
      interview.status === "scheduled" && new Date(interview.scheduled_at) > new Date(),
  );
  return (
    <article className="toon p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold">
            {application.job.is_public ? (
              <Link
                to="/browse-jobs"
                search={{ job: String(application.job.id) }}
                className="hover:text-primary"
              >
                {application.job.title}
              </Link>
            ) : (
              application.job.title
            )}
          </h2>
          <p className="text-sm text-muted-foreground">
            {application.job.company}
            {application.job.location ? ` · ${application.job.location}` : ""} · applied{" "}
            {relativeTime(application.created_at)}
            {!application.job.is_public && " · post closed"}
          </p>
        </div>
        <ApplicationBadge status={application.status} label={application.status_label} />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <ol className="relative space-y-3 border-l border-border pl-5" aria-label="Status history">
          {application.history.map((step, index) => {
            const last = index === application.history.length - 1;
            return (
              <li key={`${step.status}-${step.at}`} className="relative text-sm">
                <span
                  aria-hidden="true"
                  className={
                    "absolute -left-[1.6rem] top-1 h-3 w-3 rounded-full border-2 border-card " +
                    (last ? "bg-primary" : "bg-muted-foreground/40")
                  }
                />
                <span className={last ? "font-semibold" : "font-medium"}>
                  {APPLICATION_STATUS.find((s) => s.value === step.status)?.label ?? step.status}
                </span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {new Date(step.at).toLocaleString(undefined, {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {step.by === "recruiter" ? " · by the recruiter" : ""}
                </span>
              </li>
            );
          })}
        </ol>
        {application.match_score !== null && (
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Match when you applied</p>
            <ScoreMeter score={application.match_score} />
          </div>
        )}
      </div>

      {upcoming.length > 0 && (
        <div className="mt-4 space-y-2">
          {upcoming.map((interview) => (
            <div
              key={interview.id}
              className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm"
            >
              <CalendarClock
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">
                  Interview: {formatDateTime(interview.scheduled_at)} · {interview.mode_label} ·{" "}
                  {interview.duration_minutes} min
                </p>
                {interview.location && (
                  <p className="break-all text-muted-foreground">{interview.location}</p>
                )}
                {interview.notes && <p className="mt-1 text-muted-foreground">{interview.notes}</p>}
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => void portalApi.interviewCalendar(interview.id)}
                >
                  <CalendarPlus /> Add to calendar
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {WITHDRAWABLE.has(application.status) && (
        <div className="mt-4 flex justify-end">
          <Button variant="ghost" size="sm" onClick={onWithdraw}>
            <Undo2 /> Withdraw application
          </Button>
        </div>
      )}
    </article>
  );
}
