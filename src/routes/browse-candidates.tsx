import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  BadgeCheck,
  Bot,
  Sparkles,
  Briefcase,
  CalendarCheck,
  ChevronDown,
  EyeOff,
  FileText,
  Globe,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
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
import {
  EmptyState,
  FilterSelect,
  ScoreBreakdown,
  ScoreMeter,
  SkillChips,
} from "@/components/recruiting/widgets";
import {
  ApplicationBadge,
  ErrorNote,
  JobStatusBadge,
  LoadingRows,
  Pager,
  TabBar,
} from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { usePersistentState } from "@/components/portal/persist";
import { Avatar, ExternalCandidates } from "@/components/portal/ExternalCandidates";
import { openBlob, saveBlob } from "@/lib/download";
import {
  AVAILABILITY,
  EMPLOYMENT_TYPES,
  JOB_STATUS,
  portalApi,
  WORK_MODES,
  type CandidateAssessment,
  type CandidateMatch,
  type DirectoryCandidate,
} from "@/lib/portalApi";
import { readBlobError, recruitingApi } from "@/lib/recruitingApi";
import { getApiErrorMessage } from "@/lib/resumeApi";

type Tab = "internal" | "external";

export const Route = createFileRoute("/browse-candidates")({
  validateSearch: (search: Record<string, unknown>): { tab?: "external" } =>
    search.tab === "external" ? { tab: "external" } : {},
  component: () => (
    <RoleGate require="recruiter">
      <BrowseCandidates />
    </RoleGate>
  ),
});

function BrowseCandidates() {
  const { tab = "internal" } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Browse candidates"
      description={
        tab === "external"
          ? "Real public profiles from GitHub, GitLab, Stack Overflow and ORCID (ORCID covers every field — engineers, scientists, academics). Fetched live, never stored. For all other domains, use the Internal tab."
          : "People registered on AI Resume Hub, for any kind of role. Search, filter, or rank them against one of your jobs."
      }
    >
      <TabBar<Tab>
        label="Candidate sources"
        value={tab}
        tabs={[
          { value: "internal", label: "Internal candidates", icon: Users },
          { value: "external", label: "External candidates", icon: Globe },
        ]}
        onChange={(value) =>
          void navigate({
            to: "/browse-candidates",
            search: value === "external" ? { tab: "external" } : {},
          })
        }
      />
      {tab === "external" ? <ExternalCandidates /> : <InternalCandidates />}
    </PageShell>
  );
}

const EMPTY = {
  search: "",
  skill: "",
  location: "",
  availability: "",
  min_experience: "",
  education: "",
  certification: "",
  role_type: "",
  work_mode: "",
  job_status: "",
  job: "",
};

const JOB_STATUS_FILTER = [
  { value: "available", label: "Available (hide hired and not looking)" },
  ...JOB_STATUS.map((s) => ({ value: s.value, label: s.label })),
];

const ROLE_TYPES = [
  { value: "technical", label: "Technical" },
  { value: "non_technical", label: "Non-technical (HR, sales, marketing, finance…)" },
];

function InternalCandidates() {
  const [filters, setFilters] = usePersistentState("browse-candidates", EMPTY);
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const jobs = useLoad(() => portalApi.jobs({ scope: "mine", page_size: 100 }), []);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.candidates({ ...filters, page }),
    [filters, page],
  );
  const active = Object.entries(filters).filter(([key, value]) => value && key !== "job").length;
  const jobId = filters.job ? Number(filters.job) : null;
  const MORE = [
    "min_experience",
    "education",
    "certification",
    "availability",
    "role_type",
    "work_mode",
  ] as const;
  const moreActive = MORE.filter((key) => filters[key]).length;
  const textField = (
    key: "skill" | "location" | "min_experience" | "education" | "certification",
    label: string,
    placeholder: string,
    type = "text",
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`bc-${key}`} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={`bc-${key}`}
        type={type}
        min={type === "number" ? 0 : undefined}
        placeholder={placeholder}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </div>
  );
  const pick = (key: keyof typeof EMPTY, value: string) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    setFilters(next);
    setPage(1);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    setFilters(draft);
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="toon space-y-4 p-4 sm:p-5" aria-label="Candidate filters">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search candidates"
              placeholder="Name, role, headline or skill"
              value={draft.search}
              onChange={(e) => setDraft({ ...draft, search: e.target.value })}
              className="pl-9"
            />
          </div>
          <Button type="submit">
            <Search /> Search
          </Button>
          {active > 0 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                const next = { ...EMPTY, job: filters.job };
                setDraft(next);
                setFilters(next);
                setPage(1);
              }}
            >
              <X /> Clear ({active})
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {textField("skill", "Skill", "e.g. Payroll, SQL, SEO")}
          {textField("location", "Location", "e.g. Chennai")}
          <FilterSelect
            id="bc-job-status"
            label="Job status"
            value={draft.job_status}
            allLabel="Any job status"
            options={JOB_STATUS_FILTER}
            onChange={(value) => pick("job_status", value)}
          />
        </div>
        <details
          className="group rounded-lg border border-border"
          open={moreActive > 0 ? true : undefined}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium">
            <span className="inline-flex items-center gap-1.5">
              <ChevronDown
                className="h-4 w-4 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
              More filters
              {moreActive > 0 && (
                <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                  {moreActive}
                </span>
              )}
            </span>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              Experience, education, certification, availability, role type, work preference
            </span>
          </summary>
          <div className="grid gap-3 border-t border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
            {textField("min_experience", "Minimum experience (years)", "e.g. 3", "number")}
            {textField("education", "Qualification or education", "e.g. MBA, B.Com, B.E.")}
            {textField("certification", "Certification", "e.g. SHRM, CPA, AWS")}
            <FilterSelect
              id="bc-availability"
              label="Availability"
              value={draft.availability}
              options={AVAILABILITY}
              onChange={(value) => pick("availability", value)}
            />
            <FilterSelect
              id="bc-role-type"
              label="Role type"
              value={draft.role_type}
              allLabel="Technical and non-technical"
              options={ROLE_TYPES}
              onChange={(value) => pick("role_type", value)}
            />
            <FilterSelect
              id="bc-work-mode"
              label="Prefers to work"
              value={draft.work_mode}
              allLabel="Any arrangement"
              options={WORK_MODES}
              onChange={(value) => pick("work_mode", value)}
            />
          </div>
        </details>
        <div className="flex flex-col gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 sm:flex-row sm:items-end">
          <div className="flex-1 sm:max-w-md">
            <FilterSelect
              id="bc-job"
              label="Evaluate against one of your jobs"
              value={draft.job}
              allLabel="Don't rank (newest first)"
              options={(jobs.data?.results ?? []).map((job) => ({
                value: String(job.id),
                label: job.title,
              }))}
              onChange={(value) => pick("job", value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:flex-1">
            Ranks every candidate by fit for the job description: skills, experience, education and
            location, for any kind of role. Open a profile for a detailed AI assessment.
          </p>
        </div>
      </form>

      {error ? (
        <ErrorNote message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingRows rows={4} />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={active ? "No candidates match" : "No registered candidates yet"}
          message={
            active
              ? "Try fewer filters or a broader search."
              : "Candidates appear here once they sign up and fill in a profile or upload a resume."
          }
        />
      ) : (
        data && (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {data.count} registered {data.count === 1 ? "candidate" : "candidates"}
              {jobId && " · best fit first"}
            </p>
            <ul className="grid gap-4 lg:grid-cols-2">
              {data.results.map((candidate) => (
                <li key={candidate.id}>
                  <InternalCard candidate={candidate} onOpen={() => setOpen(candidate.id)} />
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}
      {open !== null && <CandidateDialog id={open} jobId={jobId} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ResumeButton({ id, label = "Resume" }: { id: number; label?: string }) {
  const [busy, setBusy] = useState(false);
  const view = async () => {
    setBusy(true);
    try {
      const { blob, filename } = await recruitingApi.resumeFile(id);
      const inline = blob.type.includes("pdf") || blob.type.startsWith("text/");
      if (inline && openBlob(blob)) return;
      saveBlob(blob, filename || "resume");
    } catch (problem) {
      toast.error(getApiErrorMessage(await readBlobError(problem), "Could not open the resume."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="outline" onClick={() => void view()} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <FileText />} {label}
    </Button>
  );
}

function Contact({ candidate }: { candidate: DirectoryCandidate }) {
  if (candidate.contact_hidden) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> Contact details hidden by the
        candidate
      </span>
    );
  }
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {candidate.email && (
        <a
          href={`mailto:${candidate.email}`}
          className="inline-flex items-center gap-1 hover:underline"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" /> {candidate.email}
        </a>
      )}
      {candidate.phone && (
        <span className="inline-flex items-center gap-1">
          <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {candidate.phone}
        </span>
      )}
    </span>
  );
}

function InternalCard({
  candidate,
  onOpen,
}: {
  candidate: DirectoryCandidate;
  onOpen: () => void;
}) {
  const role = candidate.preferred_role || candidate.headline;
  return (
    <article className="toon flex h-full flex-col p-5">
      <div className="flex items-start gap-3">
        <Avatar url="" name={candidate.name} />
        <div className="min-w-0 flex-1">
          {candidate.match && (
            <div className="mb-2">
              <ScoreMeter score={candidate.match.score} />
              <p className="mt-0.5 text-xs text-muted-foreground">
                Fit {candidate.match.score.toFixed(0)}/100 · {candidate.match.matched_skills.length}{" "}
                of {candidate.match.matched_skills.length + candidate.match.missing_skills.length}{" "}
                job skills
                {candidate.match.eligible ? " · meets the minimums" : ""}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{candidate.name}</h3>
            <JobStatusBadge status={candidate.job_status} label={candidate.job_status_label} />
            {candidate.availability_label && (
              <Badge variant={candidate.availability === "not_looking" ? "outline" : "success"}>
                <CalendarCheck className="h-3 w-3" aria-hidden="true" />
                {candidate.availability_label}
              </Badge>
            )}
          </div>
          {role && (
            <p className="text-sm">
              {candidate.preferred_role ? "Looking for: " : ""}
              {role}
            </p>
          )}
          {candidate.role_type && (
            <Badge variant="outline" className="mt-1">
              {candidate.role_type === "technical" ? "Technical" : "Non-technical"}
              {candidate.category
                ? ` · ${candidate.category.replace(/-/g, " ").toLowerCase()}`
                : ""}
            </Badge>
          )}
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {candidate.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden="true" /> {candidate.location}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Briefcase className="h-3 w-3" aria-hidden="true" />
              {candidate.years_experience
                ? `${candidate.years_experience} years experience`
                : "Experience not given"}
            </span>
            {candidate.education && (
              <span className="inline-flex items-center gap-1">
                <GraduationCap className="h-3 w-3" aria-hidden="true" /> {candidate.education}
              </span>
            )}
          </p>
        </div>
      </div>
      {candidate.skills.length > 0 && (
        <div className="mt-3">
          <SkillChips skills={candidate.skills} limit={10} />
        </div>
      )}
      {candidate.certifications.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {candidate.certifications.slice(0, 4).join(" · ")}
        </p>
      )}
      <div className="mt-3">
        <Contact candidate={candidate} />
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
        <span className="text-xs text-muted-foreground">
          {candidate.updated_at ? `Updated ${relativeTime(candidate.updated_at)}` : ""}
        </span>
        <div className="flex gap-2">
          {candidate.resume_id && <ResumeButton id={candidate.resume_id} />}
          <Button size="sm" onClick={onOpen}>
            View profile
          </Button>
        </div>
      </div>
    </article>
  );
}

function CandidateDialog({
  id,
  jobId,
  onClose,
}: {
  id: number;
  jobId: number | null;
  onClose: () => void;
}) {
  const { data, error, loading, reload } = useLoad(
    () => portalApi.candidate(id, jobId),
    [id, jobId],
  );
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {loading && !data ? (
          <LoadingRows rows={3} />
        ) : error || !data ? (
          <ErrorNote message={error ?? "Candidate not found."} onRetry={() => void reload()} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">{data.name}</DialogTitle>
              {data.job_status && (
                <div>
                  <JobStatusBadge status={data.job_status} label={data.job_status_label} />
                  {data.job_status_updated_at && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      updated {relativeTime(data.job_status_updated_at)}
                    </span>
                  )}
                </div>
              )}
              <DialogDescription>
                {[data.preferred_role || data.headline, data.location, data.availability_label]
                  .filter(Boolean)
                  .join(" · ") || "Registered candidate"}
              </DialogDescription>
            </DialogHeader>
            <Contact candidate={data} />
            {jobId && data.match && (
              <Assessment candidateId={data.id} jobId={jobId} match={data.match} />
            )}
            {(data.certifications.length > 0 ||
              data.preferences.work_mode ||
              data.preferences.employment_type ||
              data.preferences.locations) && (
              <section className="grid gap-3 text-sm sm:grid-cols-2">
                {data.certifications.length > 0 && (
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">Certifications</h3>
                    <ul className="list-disc pl-5 text-muted-foreground">
                      {data.certifications.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {(data.preferences.work_mode ||
                  data.preferences.employment_type ||
                  data.preferences.locations) && (
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">Job preferences</h3>
                    <p className="text-muted-foreground">
                      {[
                        WORK_MODES.find((m) => m.value === data.preferences.work_mode)?.label,
                        EMPLOYMENT_TYPES.find((t) => t.value === data.preferences.employment_type)
                          ?.label,
                        data.preferences.locations,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                )}
              </section>
            )}
            {data.about && (
              <section>
                <h3 className="mb-1 text-sm font-semibold">About</h3>
                <p className="whitespace-pre-line text-sm text-muted-foreground">{data.about}</p>
              </section>
            )}
            {data.skills.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Skills</h3>
                <SkillChips skills={data.skills} limit={30} />
              </section>
            )}
            {data.experience_list.length > 0 && (
              <section>
                <h3 className="mb-1 text-sm font-semibold">Experience</h3>
                <ul className="space-y-2 text-sm">
                  {data.experience_list.map((item, index) => (
                    <li key={index}>
                      <p className="font-medium">
                        {[item.title, item.company].filter(Boolean).join(" · ")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[item.start, item.end].filter(Boolean).join(" – ")}
                      </p>
                      {item.description && (
                        <p className="text-muted-foreground">{item.description}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(data.education_list.length > 0 || data.education) && (
              <section>
                <h3 className="mb-1 text-sm font-semibold">Education</h3>
                {data.education_list.length > 0 ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {data.education_list.map((item, index) => (
                      <li key={index}>
                        {[item.degree, item.institution, item.year].filter(Boolean).join(" · ")}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{data.education}</p>
                )}
              </section>
            )}
            {Object.values(data.links ?? {}).some(Boolean) && (
              <section className="flex flex-wrap gap-2">
                {Object.entries(data.links)
                  .filter(([, url]) => url)
                  .map(([key, url]) => (
                    <Button key={key} asChild size="sm" variant="outline">
                      <a href={url} target="_blank" rel="noopener noreferrer">
                        {key.charAt(0).toUpperCase() + key.slice(1)}
                      </a>
                    </Button>
                  ))}
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-semibold">Resumes</h3>
              {data.resumes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No resume uploaded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {data.resumes.map((resume) => (
                    <li
                      key={resume.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <span className="min-w-0 truncate">
                        {resume.filename || "Resume"}{" "}
                        <span className="text-xs text-muted-foreground">
                          · {relativeTime(resume.created_at)}
                        </span>
                      </span>
                      {resume.has_file && <ResumeButton id={resume.id} label="Open" />}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {data.applications.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">Applied to your jobs</h3>
                <ul className="space-y-2">
                  {data.applications.map((app) => (
                    <li
                      key={app.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <span>{app.job}</span>
                      <ApplicationBadge status={app.status} label={app.status_label} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Fit for the selected job: the explainable score, then an optional AI assessment. */
function Assessment({
  candidateId,
  jobId,
  match,
}: {
  candidateId: number;
  jobId: number;
  match: CandidateMatch;
}) {
  const [result, setResult] = useState<CandidateAssessment | null>(null);
  const [busy, setBusy] = useState(false);
  const assess = async () => {
    setBusy(true);
    try {
      setResult(await portalApi.assessCandidate(candidateId, jobId));
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not assess the candidate."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4"
      aria-label="Fit for the job"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Fit for the selected job</h3>
        <Button size="sm" variant="outline" onClick={() => void assess()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} AI assessment
        </Button>
      </div>
      <ScoreMeter score={match.score} />
      {match.matched_skills.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Matching skills</p>
          <SkillChips skills={match.matched_skills} variant="success" limit={12} />
        </div>
      )}
      {match.missing_skills.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Not found in the profile</p>
          <SkillChips skills={match.missing_skills} variant="warning" limit={12} />
        </div>
      )}
      {Object.keys(match.components).length > 0 && <ScoreBreakdown components={match.components} />}
      {result && (
        <div className="space-y-2 border-t border-border pt-3 text-sm">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            {result.source === "ai" ? (
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            ) : (
              <Bot className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            )}
            {result.source === "ai"
              ? "AI assessment"
              : "Assessment from the match score (no AI model configured)"}
            <Badge
              variant={
                result.recommendation === "strong fit"
                  ? "success"
                  : result.recommendation === "possible fit"
                    ? "warning"
                    : "outline"
              }
            >
              {result.recommendation}
            </Badge>
          </p>
          <p>{result.summary}</p>
          {result.strengths.length > 0 && (
            <p className="text-xs text-muted-foreground">
              <strong className="text-foreground">Strengths:</strong> {result.strengths.join("; ")}
            </p>
          )}
          {result.gaps.length > 0 && (
            <p className="text-xs text-muted-foreground">
              <strong className="text-foreground">Gaps:</strong> {result.gaps.join("; ")}
            </p>
          )}
          {result.interview_questions.length > 0 && (
            <div className="text-xs">
              <p className="font-semibold">Questions to ask</p>
              <ol className="list-decimal pl-5 text-muted-foreground">
                {result.interview_questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
