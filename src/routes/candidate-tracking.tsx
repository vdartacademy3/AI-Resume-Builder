import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  Briefcase,
  CalendarClock,
  Loader2,
  Mail,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import {
  ApplicationBadge,
  ErrorNote,
  JobStatusBadge,
  LoadingRows,
  Pager,
  StageTimeline,
  StageTracker,
  TabBar,
} from "@/components/portal/ui";
import { formatDateTime, relativeTime, useLoad } from "@/components/portal/hooks";
import { usePersistentState } from "@/components/portal/persist";
import { RecruiterConversation } from "@/components/portal/Conversation";
import { useAuth } from "@/lib/auth";
import {
  APPLICATION_STATUS,
  portalApi,
  statusLabel,
  type Application,
  type ApplicationStatus,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/candidate-tracking")({
  validateSearch: (search: Record<string, unknown>): { application?: number; status?: string } => ({
    ...(Number(search.application) > 0 ? { application: Number(search.application) } : {}),
    ...(typeof search.status === "string" && search.status ? { status: search.status } : {}),
  }),
  component: () => (
    <RoleGate require="recruiter">
      <CandidateTracking />
    </RoleGate>
  ),
});

const REFRESH_MS = 30_000;
const RECRUITER_STAGES = APPLICATION_STATUS.filter((s) => s.value !== "withdrawn");

function CandidateTracking() {
  const { application: openId, status: initialStatus } = Route.useSearch();
  const navigate = useNavigate();
  const { organization } = useAuth();
  const [filters, setFilters] = usePersistentState("candidate-tracking", {
    search: "",
    job: "",
    status: "",
  });
  const [draft, setDraft] = useState(filters.search);
  const [page, setPage] = useState(1);
  const status = initialStatus ?? filters.status;
  const jobs = useLoad(() => portalApi.jobs({ scope: "mine", page_size: 100 }), []);
  const { data, error, loading, reload } = useLoad(
    () =>
      portalApi.applications({
        search: filters.search,
        job: filters.job,
        status,
        page,
        with_counts: 1,
      }),
    [filters.search, filters.job, status, page],
  );

  // Keep recruiters and candidates in step: refresh quietly every 30 seconds.
  useEffect(() => {
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  const setStatus = (value: string) => {
    setPage(1);
    setFilters({ ...filters, status: value });
    if (initialStatus) void navigate({ to: "/candidate-tracking", search: {} });
  };
  const open = (id: number | null) =>
    void navigate({
      to: "/candidate-tracking",
      search: id ? { application: id } : {},
      replace: true,
    });
  const counts = data?.stage_counts ?? {};
  const total = Object.values(counts).reduce((sum, value) => sum + (value ?? 0), 0);

  return (
    <PageShell
      eyebrow={organization ? `${organization.name} · Recruiter Portal` : "Recruiter Portal"}
      title="Candidate tracking"
      description="See where every candidate is, update their stage, and email them. Candidates see the same progress."
      actions={
        <Button variant="outline" onClick={() => void reload()} disabled={loading}>
          <RefreshCw className={cn(loading && "animate-spin")} /> Refresh
        </Button>
      }
    >
      <section aria-label="Candidates per stage" className="toon overflow-x-auto p-3">
        <ul className="flex min-w-max gap-2">
          <li>
            <button
              type="button"
              onClick={() => setStatus("")}
              aria-pressed={!status}
              className={cn(
                "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                !status ? "border-primary bg-primary/10" : "border-border hover:border-primary/50",
              )}
            >
              <span className="block text-lg font-bold tabular-nums">{total}</span>
              All stages
            </button>
          </li>
          {RECRUITER_STAGES.map((stage) => (
            <li key={stage.value}>
              <button
                type="button"
                onClick={() => setStatus(status === stage.value ? "" : stage.value)}
                aria-pressed={status === stage.value}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                  status === stage.value
                    ? "border-primary bg-primary/10"
                    : "border-border hover:border-primary/50",
                )}
              >
                <span className="block text-lg font-bold tabular-nums">
                  {counts[stage.value] ?? 0}
                </span>
                {stage.label}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <form
        className="toon grid gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setFilters({ ...filters, search: draft.trim() });
        }}
        aria-label="Tracking filters"
      >
        <div className="space-y-1.5">
          <Label htmlFor="track-search" className="text-xs text-muted-foreground">
            Candidate or job
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="track-search"
              className="pl-9"
              placeholder="Name, email or job title"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="track-job"
          label="Job role"
          value={filters.job}
          allLabel="All jobs"
          options={(jobs.data?.results ?? []).map((job) => ({
            value: String(job.id),
            label: job.title,
          }))}
          onChange={(value) => {
            setPage(1);
            setFilters({ ...filters, job: value });
          }}
        />
        <FilterSelect
          id="track-status"
          label="Stage"
          value={status}
          allLabel="All stages"
          options={APPLICATION_STATUS}
          onChange={setStatus}
        />
        <div className="flex gap-2">
          <Button type="submit">
            <Search /> Search
          </Button>
          {(filters.search || filters.job || status) && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft("");
                setPage(1);
                setFilters({ search: "", job: "", status: "" });
                if (initialStatus) void navigate({ to: "/candidate-tracking", search: {} });
              }}
            >
              <X /> Clear
            </Button>
          )}
        </div>
      </form>

      {error ? (
        <ErrorNote message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingRows rows={4} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={total ? "No candidates at this stage" : "No candidates to track yet"}
          message={
            total
              ? "Choose another stage or clear the filters."
              : "Candidates appear here when they apply to your organisation's jobs."
          }
        />
      ) : (
        data && (
          <>
            <ul className="space-y-3" aria-label="Candidates">
              {data.results.map((application) => (
                <li key={application.id}>
                  <TrackingRow application={application} onOpen={() => open(application.id)} />
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      {openId && (
        <TrackingDialog id={openId} onClose={() => open(null)} onChanged={() => void reload()} />
      )}
    </PageShell>
  );
}

function TrackingRow({ application, onOpen }: { application: Application; onOpen: () => void }) {
  const conversation = application.conversation;
  const last = application.history[application.history.length - 1];
  return (
    <article className="toon toon-hover grid gap-3 p-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.5fr)_auto] md:items-center">
      <div className="min-w-0">
        <h2 className="truncate font-semibold">{application.candidate.name}</h2>
        <p className="flex items-center gap-1.5 truncate text-sm text-muted-foreground">
          <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {application.job.title}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <ApplicationBadge status={application.status} label={application.status_label} />
          {application.status !== "hired" &&
            (application.candidate.job_status === "hired" ||
              application.candidate.job_status === "not_looking") && (
              <JobStatusBadge
                status={application.candidate.job_status}
                label={`Profile: ${application.candidate.job_status_label}`}
              />
            )}
          {conversation && conversation.pending_suggestions > 0 && (
            <Badge variant="warning">
              <Sparkles className="h-3 w-3" aria-hidden="true" /> Suggested update
            </Badge>
          )}
          {conversation?.needs_action && !conversation.pending_suggestions && (
            <Badge variant="warning">
              <AlertCircle className="h-3 w-3" aria-hidden="true" /> Reply needs action
            </Badge>
          )}
          {conversation && conversation.messages > 0 && (
            <Badge variant="outline">
              <Mail className="h-3 w-3" aria-hidden="true" /> {conversation.messages}
            </Badge>
          )}
        </div>
      </div>
      <div className="min-w-0">
        <StageTracker status={application.status} history={application.history} />
        {last && (
          <p className="mt-1 text-xs text-muted-foreground">
            Updated {relativeTime(last.at)}
            {last.by_name ? ` by ${last.by_name}` : ""}
          </p>
        )}
      </div>
      <Button size="sm" onClick={onOpen} aria-label={`Open ${application.candidate.name}`}>
        Open
      </Button>
    </article>
  );
}

function TrackingDialog({
  id,
  onClose,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { data, error, loading, reload, setData } = useLoad(() => portalApi.application(id), [id]);
  const [tab, setTab] = useState<"progress" | "emails" | "interviews">("progress");
  const [stage, setStage] = useState<ApplicationStatus | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setStage(data.status);
  }, [data]);

  const save = async () => {
    if (!data || !stage || stage === data.status) return;
    setSaving(true);
    try {
      setData(await portalApi.updateApplication(data.id, { status: stage, note: note.trim() }));
      setNote("");
      toast.success(`Moved to ${statusLabel(stage)}. The candidate has been notified.`);
      onChanged();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the stage."));
    } finally {
      setSaving(false);
    }
  };
  const withdrawn = data?.status === "withdrawn";

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        {loading && !data ? (
          <LoadingRows rows={3} />
        ) : error || !data ? (
          <ErrorNote message={error ?? "Not found."} onRetry={() => void reload()} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">{data.candidate.name}</DialogTitle>
              <DialogDescription>
                {data.job.title} · applied {formatDateTime(data.created_at)}
                {data.candidate.email && ` · ${data.candidate.email}`}
              </DialogDescription>
            </DialogHeader>
            <StageTracker status={data.status} history={data.history} />

            <section className="rounded-xl border border-border p-4" aria-label="Update stage">
              {withdrawn ? (
                <p className="text-sm text-muted-foreground">
                  The candidate withdrew this application, so its stage can no longer change.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="track-stage">Stage</Label>
                    <select
                      id="track-stage"
                      value={stage}
                      onChange={(e) => setStage(e.target.value as ApplicationStatus)}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {RECRUITER_STAGES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="track-note">Note (optional)</Label>
                    <Input
                      id="track-note"
                      value={note}
                      maxLength={300}
                      placeholder="For example: assessment link sent"
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                  <Button onClick={() => void save()} disabled={saving || stage === data.status}>
                    {saving ? <Loader2 className="animate-spin" /> : <Save />} Update stage
                  </Button>
                </div>
              )}
            </section>

            <TabBar
              label="Candidate details"
              value={tab}
              tabs={[
                { value: "progress", label: "History" },
                {
                  value: "emails",
                  label: `Emails${data.conversation?.pending_suggestions ? " · suggestion" : ""}`,
                  icon: Mail,
                },
                { value: "interviews", label: "Interviews", icon: CalendarClock },
              ]}
              onChange={setTab}
            />
            {tab === "progress" && <StageTimeline history={data.history} />}
            {tab === "emails" && (
              <RecruiterConversation
                target={{ application: data.id }}
                currentStatus={data.status}
                onStageChanged={() => {
                  void reload();
                  onChanged();
                }}
              />
            )}
            {tab === "interviews" &&
              (data.interviews.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No interviews yet. Schedule one from Applications or the Pipeline.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.interviews.map((interview) => (
                    <li key={interview.id} className="rounded-lg border border-border p-3 text-sm">
                      <p className="font-medium">
                        {formatDateTime(interview.scheduled_at)} · {interview.mode_label}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {interview.status_label}
                        {interview.location ? ` · ${interview.location}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ))}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
