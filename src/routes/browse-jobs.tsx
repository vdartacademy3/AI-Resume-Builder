import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Flag,
  Globe,
  GraduationCap,
  IndianRupee,
  Loader2,
  MapPin,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect, ScoreMeter, SkillChips } from "@/components/recruiting/widgets";
import { ApplicationBadge, ErrorNote, LoadingRows, Pager, TabBar } from "@/components/portal/ui";
import { LiveJobs } from "@/components/portal/LiveJobs";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import {
  EMPLOYMENT_TYPES,
  formatExperience,
  formatSalary,
  portalApi,
  WORK_MODES,
  type JobPost,
  type MyResume,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { usePersistentState } from "@/components/portal/persist";

export const Route = createFileRoute("/browse-jobs")({
  validateSearch: (search: Record<string, unknown>): { job?: string; tab?: "live" } => ({
    ...(typeof search.job === "string" || typeof search.job === "number"
      ? { job: String(search.job) }
      : {}),
    ...(search.tab === "live" ? { tab: "live" as const } : {}),
  }),
  component: () => (
    <RoleGate require="candidate">
      <BrowseJobsPage />
    </RoleGate>
  ),
});

function BrowseJobsPage() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <PageShell
      eyebrow="Candidate Portal"
      title="Browse jobs"
      description={
        tab === "live"
          ? "Live openings from free public job boards (Himalayas, Remotive, Jobicy, Arbeitnow and, when set up, Adzuna). Apply on the board's own site."
          : "Every open position published by recruiters on the platform. Filter, read the full details and apply in one step."
      }
    >
      <TabBar
        label="Job sources"
        value={tab === "live" ? "live" : "platform"}
        tabs={[
          { value: "platform", label: "Posted on AI Resume Hub", icon: Briefcase },
          { value: "live", label: "From job boards", icon: Globe },
        ]}
        onChange={(value) =>
          void navigate({ to: "/browse-jobs", search: value === "live" ? { tab: "live" } : {} })
        }
      />
      {tab === "live" ? <LiveJobs /> : <BrowseJobs />}
    </PageShell>
  );
}

const EMPTY_FILTERS = {
  search: "",
  location: "",
  company: "",
  skill: "",
  employment_type: "",
  work_mode: "",
  min_salary: "",
  max_experience: "",
  ordering: "newest",
};

function BrowseJobs() {
  const { job: openJob } = Route.useSearch();
  const navigate = useNavigate();
  // Filters are remembered in this browser between visits.
  const [filters, setFilters] = usePersistentState("browse-jobs", EMPTY_FILTERS);
  const [draft, setDraft] = useState(filters);
  const [savedOnly, setSavedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.jobs({ ...filters, saved: savedOnly ? 1 : undefined, page }),
    [filters, savedOnly, page],
  );

  const toggleSave = async (job: JobPost) => {
    try {
      if (job.saved) await portalApi.unsaveJob(job.id);
      else await portalApi.saveJob(job.id);
      toast.success(job.saved ? "Removed from saved jobs" : "Saved. Find it under Saved jobs.");
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update saved jobs."));
    }
  };
  const setOpen = (id: number | null) =>
    void navigate({ to: "/browse-jobs", search: id ? { job: String(id) } : {}, replace: true });

  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    setFilters(draft);
  };
  const active = Object.entries(filters).filter(
    ([key, value]) => value && key !== "ordering",
  ).length;

  return (
    <>
      <form onSubmit={apply} className="toon space-y-4 p-4 sm:p-5" aria-label="Job filters">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search jobs"
              placeholder="Job title, company, skill or keyword"
              value={draft.search}
              onChange={(e) => setDraft({ ...draft, search: e.target.value })}
              className="pl-9"
            />
          </div>
          <Button type="submit">
            <Search /> Search
          </Button>
          <Button
            type="button"
            variant={savedOnly ? "default" : "outline"}
            aria-pressed={savedOnly}
            onClick={() => {
              setPage(1);
              setSavedOnly((value) => !value);
            }}
          >
            <BookmarkCheck /> Saved jobs
          </Button>
          {active > 0 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY_FILTERS);
                setFilters(EMPTY_FILTERS);
                setPage(1);
              }}
            >
              <X /> Clear ({active})
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["location", "Location", "e.g. Chennai"],
              ["company", "Company", "e.g. Acme"],
              ["skill", "Skill", "e.g. SQL"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`f-${key}`} className="text-xs text-muted-foreground">
                {label}
              </Label>
              <Input
                id={`f-${key}`}
                placeholder={placeholder}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </div>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="f-salary" className="text-xs text-muted-foreground">
              Minimum salary (per year)
            </Label>
            <Input
              id="f-salary"
              type="number"
              min={0}
              placeholder="e.g. 600000"
              value={draft.min_salary}
              onChange={(e) => setDraft({ ...draft, min_salary: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-exp" className="text-xs text-muted-foreground">
              My experience (years)
            </Label>
            <Input
              id="f-exp"
              type="number"
              min={0}
              step="0.5"
              placeholder="Show jobs I qualify for"
              value={draft.max_experience}
              onChange={(e) => setDraft({ ...draft, max_experience: e.target.value })}
            />
          </div>
          <FilterSelect
            id="f-type"
            label="Employment type"
            value={draft.employment_type}
            options={EMPLOYMENT_TYPES}
            onChange={(value) => setDraft({ ...draft, employment_type: value })}
          />
          <FilterSelect
            id="f-mode"
            label="Work mode"
            value={draft.work_mode}
            options={WORK_MODES}
            onChange={(value) => setDraft({ ...draft, work_mode: value })}
          />
          <FilterSelect
            id="f-order"
            label="Sort by"
            value={draft.ordering}
            allLabel="Newest first"
            options={[
              { value: "salary", label: "Highest salary" },
              { value: "title", label: "Title A–Z" },
              { value: "oldest", label: "Oldest first" },
            ]}
            onChange={(value) => {
              const next = { ...draft, ordering: value || "newest" };
              setDraft(next);
              setFilters(next);
              setPage(1);
            }}
          />
        </div>
      </form>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows rows={4} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" />}
          title={
            savedOnly
              ? "No saved jobs"
              : active
                ? "No jobs match these filters"
                : "No open jobs yet"
          }
          message={
            savedOnly
              ? "Use the bookmark on any job to keep it here."
              : active
                ? "Try fewer filters or a broader search."
                : "When recruiters publish jobs they appear here. Meanwhile, see live openings from public job boards."
          }
          action={
            !active && (
              <>
                <Button asChild>
                  <Link to="/browse-jobs" search={{ tab: "live" }}>
                    <Globe /> Jobs from job boards
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/profile">Complete my profile</Link>
                </Button>
              </>
            )
          }
        />
      ) : (
        data && (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {data.count} {data.count === 1 ? "job" : "jobs"} found
            </p>
            <ul className="grid gap-4 lg:grid-cols-2">
              {data.results.map((job) => (
                <li key={job.id}>
                  <JobCard
                    job={job}
                    onOpen={() => setOpen(job.id)}
                    onSave={() => void toggleSave(job)}
                  />
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      {openJob && (
        <JobDialog
          id={Number(openJob)}
          onClose={() => setOpen(null)}
          onApplied={() => void reload()}
        />
      )}
    </>
  );
}

function JobCard({
  job,
  onOpen,
  onSave,
}: {
  job: JobPost;
  onOpen: () => void;
  onSave: () => void;
}) {
  return (
    <article className="toon toon-hover flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold leading-snug">{job.title}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            {job.company}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {job.my_application && (
            <ApplicationBadge status={job.my_application.status} label="Applied" />
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-pressed={job.saved}
            aria-label={job.saved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`}
            onClick={onSave}
          >
            {job.saved ? (
              <BookmarkCheck className="h-4 w-4 text-primary" />
            ) : (
              <Bookmark className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {job.location || "Location flexible"} · {job.work_mode_label}
        </span>
        <span className="inline-flex items-center gap-1">
          <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
          {formatSalary(job)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {formatExperience(job)} · {job.employment_type_label}
        </span>
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{job.description}</p>
      <div className="mt-3">
        <SkillChips skills={job.skills} limit={6} />
      </div>
      <div className="mt-auto flex items-center justify-between gap-3 pt-4">
        <span className="text-xs text-muted-foreground">Posted {relativeTime(job.created_at)}</span>
        <Button size="sm" onClick={onOpen}>
          {job.my_application ? "View" : "View and apply"}
        </Button>
      </div>
    </article>
  );
}

function JobDialog({
  id,
  onClose,
  onApplied,
}: {
  id: number;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { data: job, error, loading, reload } = useLoad(() => portalApi.job(id), [id]);
  const [applying, setApplying] = useState(false);
  const [reporting, setReporting] = useState(false);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {loading && !job ? (
          <LoadingRows rows={3} />
        ) : error || !job ? (
          <ErrorNote
            message={error ?? "This job is no longer available."}
            onRetry={() => void reload()}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">{job.title}</DialogTitle>
              <DialogDescription>
                {job.company} · {job.location || "Location flexible"} · {job.work_mode_label} ·{" "}
                {job.employment_type_label}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3 rounded-lg bg-secondary/50 p-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Salary</p>
                <p className="font-medium">{formatSalary(job)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Experience</p>
                <p className="font-medium">{formatExperience(job)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Openings</p>
                <p className="font-medium">
                  {job.openings}
                  {job.closes_on ? ` · closes ${new Date(job.closes_on).toLocaleDateString()}` : ""}
                </p>
              </div>
            </div>

            {job.my_match && (
              <section className="rounded-lg border border-border p-4" aria-label="Your match">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold">Your match</p>
                  {job.my_match.eligible ? (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" /> You meet the requirements
                    </Badge>
                  ) : (
                    <Badge variant="warning">Partly matches</Badge>
                  )}
                </div>
                <ScoreMeter score={job.my_match.score} className="mt-2" />
                {job.my_match.reasons.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
                    {job.my_match.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                )}
                {job.my_match.missing_skills.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-xs text-muted-foreground">Skills to highlight or add</p>
                    <SkillChips skills={job.my_match.missing_skills} variant="warning" limit={10} />
                  </div>
                )}
              </section>
            )}

            <section>
              <h3 className="mb-1 text-sm font-semibold">About the role</h3>
              <p className="whitespace-pre-line text-sm text-muted-foreground">{job.description}</p>
            </section>
            {job.skills.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Required skills</h3>
                <SkillChips skills={job.skills} limit={40} />
              </section>
            )}
            {job.qualifications && (
              <section>
                <h3 className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
                  <GraduationCap className="h-4 w-4" /> Qualifications
                </h3>
                <p className="whitespace-pre-line text-sm text-muted-foreground">
                  {job.qualifications}
                </p>
              </section>
            )}
            {job.eligibility && (
              <section>
                <h3 className="mb-1 text-sm font-semibold">Who can apply</h3>
                <p className="whitespace-pre-line text-sm text-muted-foreground">
                  {job.eligibility}
                </p>
              </section>
            )}

            <DialogFooter className="flex-wrap gap-2 sm:justify-between">
              <Button variant="ghost" size="sm" onClick={() => setReporting(true)}>
                <Flag /> Report this job
              </Button>
              {job.my_application ? (
                <div className="flex items-center gap-2">
                  <ApplicationBadge status={job.my_application.status} label="You applied" />
                  <Button asChild variant="outline">
                    <Link to="/my-applications">Track application</Link>
                  </Button>
                </div>
              ) : (
                <Button onClick={() => setApplying(true)}>
                  <Send /> Apply now
                </Button>
              )}
            </DialogFooter>
          </>
        )}
        {applying && job && (
          <ApplyDialog
            job={job}
            onClose={() => setApplying(false)}
            onDone={() => {
              setApplying(false);
              void reload();
              onApplied();
            }}
          />
        )}
        {reporting && job && <ReportDialog jobId={job.id} onClose={() => setReporting(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ApplyDialog({
  job,
  onClose,
  onDone,
}: {
  job: JobPost;
  onClose: () => void;
  onDone: () => void;
}) {
  const [resumes, setResumes] = useState<MyResume[] | null>(null);
  const [resumeId, setResumeId] = useState<string>("");
  const [cover, setCover] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (select?: number) => {
    try {
      const list = await portalApi.myResumes();
      setResumes(list);
      if (select) setResumeId(String(select));
      else if (list[0]) setResumeId((current) => current || String(list[0].id));
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not load your resumes."));
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const created = await portalApi.uploadResume(file);
      toast.success("Resume uploaded");
      await load(created.id);
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Upload failed."));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await portalApi.apply(job.id, {
        resume_id: resumeId ? Number(resumeId) : null,
        cover_letter: cover,
      });
      toast.success(`Applied for ${job.title}`);
      onDone();
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not apply."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Apply for {job.title}</DialogTitle>
          <DialogDescription>
            {job.company}. Choose the resume to send. The recruiter sees it with your profile.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Resume</legend>
          {resumes === null ? (
            <LoadingRows rows={1} />
          ) : resumes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              You have no uploaded resumes yet. Upload one below, or apply with your profile if it
              lists your skills and experience.
            </p>
          ) : (
            resumes.map((resume) => (
              <label
                key={resume.id}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5"
              >
                <input
                  aria-label={resume.original_filename || resume.name || "Resume"}
                  type="radio"
                  name="resume"
                  value={resume.id}
                  checked={resumeId === String(resume.id)}
                  onChange={() => setResumeId(String(resume.id))}
                  className="mt-1 accent-[var(--primary)]"
                />
                <span className="min-w-0 text-sm">
                  <span className="block truncate font-medium">
                    {resume.original_filename || resume.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Uploaded {relativeTime(resume.created_at)} · {resume.skills.length} skills found
                  </span>
                </span>
              </label>
            ))
          )}
          <label
            htmlFor="apply-upload"
            className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-primary hover:underline"
          >
            {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
            {uploading ? "Uploading..." : "Upload a new resume (PDF, DOCX or TXT)"}
            <input
              id="apply-upload"
              type="file"
              accept=".pdf,.docx,.txt"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </label>
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor="cover">Cover note (optional)</Label>
          <Textarea
            id="cover"
            rows={4}
            maxLength={5000}
            value={cover}
            onChange={(e) => setCover(e.target.value)}
            placeholder="A few lines on why you are a good fit."
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={submitting || uploading}>
            {submitting ? <Loader2 className="animate-spin" /> : <Send />}
            Submit application
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({ jobId, onClose }: { jobId: number; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { detail } = await portalApi.reportJob(jobId, reason.trim());
      toast.success(detail);
      onClose();
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not send the report."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Report this job</DialogTitle>
          <DialogDescription>
            Tell the administrators what is wrong, for example a scam, misleading details or
            inappropriate content.
          </DialogDescription>
        </DialogHeader>
        <Label htmlFor="report-reason">Reason</Label>
        <Textarea
          id="report-reason"
          rows={4}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => void submit()}
            disabled={busy || reason.trim().length < 10}
          >
            {busy && <Loader2 className="animate-spin" />}
            Send report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
