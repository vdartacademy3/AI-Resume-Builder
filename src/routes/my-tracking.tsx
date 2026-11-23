import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  ListChecks,
  Mail,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState } from "@/components/recruiting/widgets";
import {
  ApplicationBadge,
  ErrorNote,
  LoadingRows,
  StageTimeline,
  StageTracker,
  TabBar,
} from "@/components/portal/ui";
import { formatDateTime, relativeTime, useLoad } from "@/components/portal/hooks";
import { CandidateConversation } from "@/components/portal/Conversation";
import { portalApi, type Application } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/my-tracking")({
  component: () => (
    <RoleGate require="candidate">
      <MyTracking />
    </RoleGate>
  ),
});

function MyTracking() {
  const { data, error, loading, reload } = useLoad(
    () => portalApi.applications({ page_size: 50 }),
    [],
  );
  // Stay in step with the recruiters: refresh quietly every 30 seconds.
  useEffect(() => {
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return (
    <PageShell
      eyebrow="Candidate Portal"
      title="My progress"
      description="Where each application stands, what comes next, your interviews and messages from recruiters."
      actions={
        <Button variant="outline" onClick={() => void reload()} disabled={loading}>
          <RefreshCw className={cn(loading && "animate-spin")} /> Refresh
        </Button>
      }
    >
      {error ? (
        <ErrorNote message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingRows rows={3} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title="Nothing to track yet"
          message="Apply to a job and its progress appears here, from application to offer."
          action={
            <Button asChild>
              <Link to="/browse-jobs">Browse jobs</Link>
            </Button>
          }
        />
      ) : (
        data && (
          <ul className="space-y-4" aria-label="My applications">
            {data.results.map((application) => (
              <li key={application.id}>
                <TrackingCard application={application} onChanged={() => void reload()} />
              </li>
            ))}
          </ul>
        )
      )}
    </PageShell>
  );
}

function TrackingCard({
  application,
  onChanged,
}: {
  application: Application;
  onChanged: () => void;
}) {
  const unread = application.conversation?.unread_for_candidate ?? 0;
  const [open, setOpen] = useState(unread > 0);
  const [tab, setTab] = useState<"messages" | "history" | "interviews">(
    unread > 0 ? "messages" : "history",
  );
  const upcoming = application.interviews.find(
    (interview) =>
      interview.status === "scheduled" && new Date(interview.scheduled_at) > new Date(),
  );
  const last = application.history[application.history.length - 1];

  const calendar = async (id: number) => {
    try {
      await portalApi.interviewCalendar(id);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not download the invite."));
    }
  };

  return (
    <article className="toon p-4 sm:p-5" aria-label={application.job.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold">{application.job.title}</h2>
          <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              {application.job.company}
            </span>
            {application.job.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {application.job.location}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ApplicationBadge status={application.status} label={application.status_label} />
          {unread > 0 && (
            <Badge variant="warning">
              <Mail className="h-3 w-3" aria-hidden="true" /> {unread} new{" "}
              {unread === 1 ? "message" : "messages"}
            </Badge>
          )}
        </div>
      </div>

      <div className="mt-4">
        <StageTracker status={application.status} history={application.history} />
        {last && (
          <p className="mt-1 text-xs text-muted-foreground">
            Last update {relativeTime(last.at)} · applied {formatDateTime(application.created_at)}
          </p>
        )}
      </div>

      {upcoming && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <p className="flex items-start gap-2">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Interview:</strong> {formatDateTime(upcoming.scheduled_at)} ·{" "}
              {upcoming.mode_label} · {upcoming.duration_minutes} minutes
              {upcoming.location && <> · {upcoming.location}</>}
            </span>
          </p>
          <Button size="sm" variant="outline" onClick={() => void calendar(upcoming.id)}>
            <Download /> Add to calendar
          </Button>
        </div>
      )}

      <Button
        variant="ghost"
        size="sm"
        className="mt-3"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <ChevronUp /> : <ChevronDown />}
        {open ? "Hide details" : "Details, messages and history"}
      </Button>

      {open && (
        <div className="mt-3 space-y-4 border-t border-border pt-4">
          <TabBar
            label="Application details"
            value={tab}
            tabs={[
              { value: "messages", label: "Messages", icon: Mail },
              { value: "history", label: "Progress history" },
              { value: "interviews", label: "Interviews", icon: CalendarClock },
            ]}
            onChange={(value) => {
              setTab(value);
              if (value === "messages" && unread) window.setTimeout(onChanged, 800);
            }}
          />
          {tab === "messages" && <CandidateConversation applicationId={application.id} />}
          {tab === "history" && <StageTimeline history={application.history} />}
          {tab === "interviews" &&
            (application.interviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">No interviews scheduled yet.</p>
            ) : (
              <ul className="space-y-2">
                {application.interviews.map((interview) => (
                  <li key={interview.id} className="rounded-lg border border-border p-3 text-sm">
                    <p className="font-medium">
                      {formatDateTime(interview.scheduled_at)} · {interview.mode_label}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {interview.status_label}
                      {interview.location ? ` · ${interview.location}` : ""}
                      {interview.notes ? ` · ${interview.notes}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ))}
          <p className="text-xs text-muted-foreground">
            Stages are updated by the recruiting team. To withdraw, use{" "}
            <Link to="/my-applications" className="font-medium text-primary hover:underline">
              My Applications
            </Link>
            .
          </p>
        </div>
      )}
    </article>
  );
}
