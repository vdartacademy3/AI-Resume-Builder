import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Download,
  CheckCircle2,
  ClipboardList,
  Eye,
  Loader2,
  Mail,
  Phone,
  Save,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyState,
  FilterSelect,
  ScoreBreakdown,
  ScoreMeter,
  SkillChips,
} from "@/components/recruiting/widgets";
import { openBlob } from "@/lib/download";
import {
  APPLICATION_STATUS,
  portalApi,
  type ApplicationStatus,
  type Interview,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { ApplicationBadge, ErrorNote, LoadingRows, Pager } from "./ui";
import { formatDateTime, relativeTime, useLoad } from "./hooks";
import { usePersistentState } from "./persist";
import { RecruiterConversation } from "@/components/portal/Conversation";

const RECRUITER_STATUSES = APPLICATION_STATUS.filter((s) => s.value !== "withdrawn");

export function ApplicationsBoard({
  scope,
  initialJob = "",
  initialStatus = "",
  initialEligible = false,
  statusOptions,
}: {
  scope: "recruiter" | "admin";
  initialJob?: string;
  initialStatus?: string;
  initialEligible?: boolean;
  /** Limits the status filter, for example to the shortlist stages. */
  statusOptions?: Array<{ value: string; label: string }>;
}) {
  const [job, setJob] = useState(initialJob);
  const [status, setStatus] = useState(initialStatus);
  const [eligible, setEligible] = useState(initialEligible);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [ordering, setOrdering] = usePersistentState(`applications-order-${scope}`, "");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const filters = {
    job,
    status: status || statusOptions?.map((s) => s.value).join(","),
    eligible: eligible ? 1 : undefined,
    search: query,
    ordering,
  };

  const jobs = useLoad(
    () => portalApi.jobs({ scope: scope === "admin" ? "all" : "mine", page_size: 100 }),
    [scope],
  );
  const { data, error, loading, reload } = useLoad(
    () => portalApi.applications({ ...filters, page }),
    [job, status, eligible, query, ordering, page],
  );
  // A new page or filter starts a fresh selection.
  useEffect(() => setSelected(new Set()), [data]);

  const visibleIds = (data?.results ?? []).filter((a) => a.status !== "withdrawn").map((a) => a.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggle = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulk = async (next: ApplicationStatus) => {
    setBulkBusy(true);
    try {
      const result = await portalApi.bulkUpdateApplications([...selected], next);
      toast.success(
        `${result.updated} ${result.updated === 1 ? "application" : "applications"} set to ${
          APPLICATION_STATUS.find((s) => s.value === next)?.label
        }. Candidates were notified.`,
      );
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the selection."));
    } finally {
      setBulkBusy(false);
    }
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      await portalApi.exportApplications(filters);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not export."));
    } finally {
      setExporting(false);
    }
  };
  const reset =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setPage(1);
      setter(value);
    };

  return (
    <div className="space-y-4">
      <form
        className="toon grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setQuery(search);
        }}
      >
        <div className="space-y-1.5 lg:col-span-2">
          <label htmlFor="apps-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="apps-search"
              className="pl-9"
              placeholder="Candidate, email or job, then press Enter"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="apps-job"
          label="Job"
          value={job}
          allLabel="All jobs"
          options={(jobs.data?.results ?? []).map((j) => ({ value: String(j.id), label: j.title }))}
          onChange={reset(setJob)}
        />
        <FilterSelect
          id="apps-status"
          label="Status"
          value={status}
          allLabel={statusOptions ? "All shortlist stages" : "All"}
          options={statusOptions ?? APPLICATION_STATUS}
          onChange={reset(setStatus)}
        />
        <FilterSelect
          id="apps-order"
          label="Sort"
          value={ordering}
          allLabel="Newest first"
          options={[
            { value: "score", label: "Best match first" },
            { value: "oldest", label: "Oldest first" },
          ]}
          onChange={reset(setOrdering)}
        />
        <div className="flex items-center gap-2 text-sm lg:col-span-5">
          <Checkbox
            id="apps-eligible"
            checked={eligible}
            onChange={(e) => reset(setEligible)(e.target.checked)}
          />
          <label htmlFor="apps-eligible">
            Only candidates who meet the job's eligibility criteria
          </label>
        </div>
      </form>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title="No applications match"
          message="Applications appear here as soon as candidates apply to your posts."
        />
      ) : (
        data && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {data.count} {data.count === 1 ? "application" : "applications"}
                {selected.size > 0 && ` · ${selected.size} selected`}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void exportExcel()}
                disabled={exporting}
              >
                {exporting ? <Loader2 className="animate-spin" /> : <Download />} Export to Excel
              </Button>
            </div>
            {selected.size > 0 && (
              <div
                role="toolbar"
                aria-label="Bulk actions"
                className="sticky top-20 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-card p-3 shadow-md"
              >
                <span className="mr-2 text-sm font-medium">{selected.size} selected:</span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void bulk("under_review")}
                >
                  Mark under review
                </Button>
                <Button size="sm" disabled={bulkBusy} onClick={() => void bulk("shortlisted")}>
                  Shortlist
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={bulkBusy}
                  onClick={() => void bulk("rejected")}
                >
                  Reject
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
              </div>
            )}
            <ul className="space-y-3 md:hidden">
              {data.results.map((app) => (
                <li key={app.id} className="toon space-y-2 p-4">
                  <div className="flex items-start gap-3">
                    {app.status !== "withdrawn" && (
                      <Checkbox
                        aria-label={`Select ${app.candidate.name}`}
                        checked={selected.has(app.id)}
                        onChange={() => toggle(app.id)}
                        className="mt-1"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{app.candidate.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {app.job.title} · {relativeTime(app.created_at)}
                      </p>
                    </div>
                    <ApplicationBadge status={app.status} label={app.status_label} />
                  </div>
                  {app.match_score !== null && <ScoreMeter score={app.match_score} />}
                  <Button size="sm" className="w-full" onClick={() => setOpenId(app.id)}>
                    Review
                  </Button>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="w-10 px-4 py-3">
                      <Checkbox
                        aria-label="Select all on this page"
                        checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(visibleIds))}
                      />
                    </th>
                    <th className="px-4 py-3 font-medium">Candidate</th>
                    <th className="px-4 py-3 font-medium">Job</th>
                    <th className="w-40 px-4 py-3 font-medium">Match</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Applied</th>
                    <th className="px-4 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((app) => (
                    <tr key={app.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        {app.status !== "withdrawn" && (
                          <Checkbox
                            aria-label={`Select ${app.candidate.name}`}
                            checked={selected.has(app.id)}
                            onChange={() => toggle(app.id)}
                          />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{app.candidate.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {app.candidate.headline ||
                            app.candidate.location ||
                            app.candidate.username}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p>{app.job.title}</p>
                        <p className="text-xs text-muted-foreground">{app.job.company}</p>
                      </td>
                      <td className="px-4 py-3">
                        {app.match_score !== null ? <ScoreMeter score={app.match_score} /> : "—"}
                        {app.eligible && (
                          <Badge variant="success" className="mt-1">
                            <CheckCircle2 className="h-3 w-3" /> Eligible
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <ApplicationBadge status={app.status} label={app.status_label} />
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {relativeTime(app.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" onClick={() => setOpenId(app.id)}>
                          Review
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      {openId !== null && (
        <ApplicationDialog
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => void reload()}
        />
      )}
    </div>
  );
}

export function ApplicationDialog({
  id,
  onClose,
  onChanged,
}: {
  id: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const {
    data: app,
    setData,
    error,
    loading,
    reload,
  } = useLoad(() => portalApi.application(id), [id]);
  const [status, setStatus] = useState<ApplicationStatus>("applied");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState(false);
  const [scheduling, setScheduling] = useState(false);

  useEffect(() => {
    if (app) {
      setStatus(app.status);
      setNotes(app.recruiter_notes);
    }
  }, [app]);

  const save = async () => {
    if (!app) return;
    setSaving(true);
    try {
      const updated = await portalApi.updateApplication(app.id, {
        ...(status !== app.status ? { status } : {}),
        recruiter_notes: notes,
      });
      setData(updated);
      toast.success(
        status !== app.status
          ? `Status set to ${updated.status_label}. The candidate was notified.`
          : "Notes saved",
      );
      onChanged();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not save."));
    } finally {
      setSaving(false);
    }
  };

  const openResume = async () => {
    if (!app) return;
    setOpening(true);
    try {
      const blob = await portalApi.applicationResume(app.id);
      if (!openBlob(blob)) toast.error("Allow pop-ups to view the resume.");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not open the resume."));
    } finally {
      setOpening(false);
    }
  };

  const setInterview = async (interview: Interview, next: Interview["status"]) => {
    try {
      await portalApi.updateInterview(interview.id, { status: next });
      toast.success(next === "cancelled" ? "Interview cancelled" : "Interview marked as completed");
      void reload();
      onChanged();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the interview."));
    }
  };

  const withdrawn = app?.status === "withdrawn";

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        {loading && !app ? (
          <LoadingRows rows={3} />
        ) : error || !app ? (
          <ErrorNote message={error ?? "Not found."} onRetry={() => void reload()} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">{app.candidate.name}</DialogTitle>
              <DialogDescription>
                Applied for {app.job.title} at {app.job.company} · {formatDateTime(app.created_at)}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 md:grid-cols-2">
              <section className="space-y-2 rounded-lg border border-border p-4 text-sm">
                <h3 className="font-semibold">Candidate</h3>
                {app.candidate.headline && <p>{app.candidate.headline}</p>}
                <p className="text-muted-foreground">
                  {app.candidate.location || "Location not given"} ·{" "}
                  {app.candidate.years_experience} years experience
                </p>
                {app.candidate.contact_hidden ? (
                  <p className="text-xs text-muted-foreground">
                    This candidate keeps contact details private. Use the status and interview
                    tools; the candidate is notified of every update.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {app.candidate.email && (
                      <a
                        href={`mailto:${app.candidate.email}`}
                        className="flex items-center gap-2 text-primary hover:underline"
                      >
                        <Mail className="h-4 w-4" /> {app.candidate.email}
                      </a>
                    )}
                    {app.candidate.phone && (
                      <a
                        href={`tel:${app.candidate.phone}`}
                        className="flex items-center gap-2 text-primary hover:underline"
                      >
                        <Phone className="h-4 w-4" /> {app.candidate.phone}
                      </a>
                    )}
                  </div>
                )}
                <SkillChips skills={app.candidate.skills} limit={15} />
              </section>
              <section className="space-y-2 rounded-lg border border-border p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">Match</h3>
                  {app.eligible ? (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" /> Meets eligibility
                    </Badge>
                  ) : (
                    <Badge variant="warning">Below criteria</Badge>
                  )}
                </div>
                {app.match_score !== null && <ScoreMeter score={app.match_score} />}
                {app.match.reasons && app.match.reasons.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-muted-foreground">
                    {app.match.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                )}
                {app.match.components && <ScoreBreakdown components={app.match.components} />}
              </section>
            </div>

            <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
              <div>
                <h3 className="font-semibold">Resume</h3>
                <p className="text-muted-foreground">
                  {app.resume
                    ? `${app.resume.original_filename || app.resume.name} · ${app.resume.experience_years} years · ${app.resume.highest_education || "education not detected"}`
                    : "Applied with profile details only."}
                </p>
              </div>
              {app.resume && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void openResume()}
                  disabled={opening}
                >
                  {opening ? <Loader2 className="animate-spin" /> : <Eye />} Open resume
                </Button>
              )}
            </section>

            {app.cover_letter && (
              <section className="rounded-lg border border-border p-4 text-sm">
                <h3 className="mb-1 font-semibold">Cover note</h3>
                <p className="whitespace-pre-line text-muted-foreground">{app.cover_letter}</p>
              </section>
            )}

            <section className="space-y-3 rounded-lg border border-border p-4">
              <h3 className="text-sm font-semibold">Decision</h3>
              {withdrawn ? (
                <p className="text-sm text-muted-foreground">
                  The candidate withdrew this application.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="app-status">Status</Label>
                  <Select
                    value={status}
                    onValueChange={(value) => setStatus(value as ApplicationStatus)}
                  >
                    <SelectTrigger id="app-status" className="sm:w-64">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RECRUITER_STATUSES.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="app-notes">Private notes (not shown to the candidate)</Label>
                <Textarea
                  id="app-notes"
                  rows={3}
                  value={notes}
                  maxLength={4000}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void save()} disabled={saving}>
                  {saving ? <Loader2 className="animate-spin" /> : <Save />} Save
                </Button>
                {!withdrawn && app.status !== "rejected" && (
                  <Button variant="outline" onClick={() => setScheduling((v) => !v)}>
                    <CalendarPlus /> Schedule interview
                  </Button>
                )}
              </div>
              <ol
                className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground"
                aria-label="Status history"
              >
                {app.history.map((step) => (
                  <li key={`${step.status}-${step.at}`}>
                    {APPLICATION_STATUS.find((s) => s.value === step.status)?.label ?? step.status}{" "}
                    · {new Date(step.at).toLocaleDateString()} ({step.by_name ?? step.by})
                  </li>
                ))}
              </ol>
            </section>

            {scheduling && (
              <ScheduleForm
                applicationId={app.id}
                onDone={() => {
                  setScheduling(false);
                  void reload();
                  onChanged();
                }}
              />
            )}

            {app.interviews.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Interviews</h3>
                {app.interviews.map((interview) => (
                  <div
                    key={interview.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
                  >
                    <div className="flex items-start gap-2">
                      <CalendarClock className="mt-0.5 h-4 w-4 text-amber-600" />
                      <div>
                        <p className="font-medium">
                          {formatDateTime(interview.scheduled_at)} · {interview.mode_label} ·{" "}
                          {interview.duration_minutes} min
                        </p>
                        <p className="break-all text-xs text-muted-foreground">
                          {interview.status_label}
                          {interview.location ? ` · ${interview.location}` : ""}
                        </p>
                      </div>
                    </div>
                    {interview.status === "scheduled" && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void portalApi.interviewCalendar(interview.id)}
                        >
                          <CalendarDays /> Calendar
                        </Button>
                        <RescheduleButton
                          interview={interview}
                          onDone={() => {
                            void reload();
                            onChanged();
                          }}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void setInterview(interview, "completed")}
                        >
                          <CheckCircle2 /> Completed
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void setInterview(interview, "cancelled")}
                        >
                          <XCircle /> Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )}

            <div className="rounded-xl border border-border p-4">
              <RecruiterConversation
                target={{ application: app.id }}
                currentStatus={app.status}
                onStageChanged={() => {
                  void reload();
                  onChanged();
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Full journey, history and replies:{" "}
              <Link
                to="/candidate-tracking"
                search={{ application: app.id }}
                className="font-medium text-primary hover:underline"
              >
                open in Candidate Tracking
              </Link>
              .
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function defaultSlot() {
  const date = new Date(Date.now() + 2 * 86_400_000);
  date.setHours(11, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ScheduleForm({ applicationId, onDone }: { applicationId: number; onDone: () => void }) {
  const [when, setWhen] = useState(defaultSlot);
  const [duration, setDuration] = useState("30");
  const [mode, setMode] = useState<Interview["mode"]>("video");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await portalApi.scheduleInterview({
        application: applicationId,
        scheduled_at: new Date(when).toISOString(),
        duration_minutes: Number(duration) || 30,
        mode,
        location,
        notes,
      });
      toast.success("Interview scheduled. The candidate was notified.");
      onDone();
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not schedule the interview."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4"
      aria-label="Schedule an interview"
    >
      <h3 className="text-sm font-semibold">Schedule an interview</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="iv-when">Date and time</Label>
          <Input
            id="iv-when"
            type="datetime-local"
            required
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-duration">Duration (minutes)</Label>
          <Input
            id="iv-duration"
            type="number"
            min={5}
            max={480}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-mode">Format</Label>
          <Select value={mode} onValueChange={(value) => setMode(value as Interview["mode"])}>
            <SelectTrigger id="iv-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="video">Video call</SelectItem>
              <SelectItem value="phone">Phone</SelectItem>
              <SelectItem value="onsite">On site</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="iv-location">
          {mode === "onsite" ? "Address" : "Meeting link or phone number"}
        </Label>
        <Input
          id="iv-location"
          value={location}
          maxLength={300}
          onChange={(e) => setLocation(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="iv-notes">Message to the candidate (optional)</Label>
        <Textarea id="iv-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Schedule and notify
      </Button>
    </form>
  );
}

function toLocalInput(value: string) {
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Move a scheduled interview to a new time; the server refuses past times and clashes. */
export function RescheduleButton({
  interview,
  onDone,
}: {
  interview: Interview;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState(() => toLocalInput(interview.scheduled_at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await portalApi.updateInterview(interview.id, { scheduled_at: new Date(when).toISOString() });
      toast.success("Interview moved. The candidate was notified.");
      setOpen(false);
      onDone();
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not reschedule."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CalendarClock /> Reschedule
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reschedule interview</DialogTitle>
            <DialogDescription>
              {interview.candidate_name} · {interview.job_title}
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor={`resched-${interview.id}`}>New date and time</Label>
          <Input
            id={`resched-${interview.id}`}
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Move and notify
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
