import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Briefcase,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import {
  EmptyState,
  FileDropzone,
  ScoreBreakdown,
  ScoreMeter,
  SkillChips,
  StatusBadge,
} from "@/components/recruiting/widgets";
import { formatDate } from "@/components/recruiting/format";
import { jobBoardLinks } from "@/lib/jobLinks";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { openBlob, saveBlob } from "@/lib/download";
import { getApiErrorMessage } from "@/lib/resumeApi";
import {
  readBlobError,
  recruitingApi,
  type IntegrationStatus,
  type JobListing,
  type MatchResult,
  type PortalResume,
} from "@/lib/recruitingApi";

export const Route = createFileRoute("/jobs")({
  component: () => (
    <RoleGate require="candidate">
      <JobsPage />
    </RoleGate>
  ),
});

function JobsPage() {
  const [resume, setResume] = useState<PortalResume | null | undefined>(undefined);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);

  const load = () => {
    recruitingApi
      .myResume()
      .then(setResume)
      .catch((err) => {
        setResume(null);
        toast.error(getApiErrorMessage(err, "Could not load your resume."));
      });
  };

  useEffect(() => {
    load();
    recruitingApi
      .status()
      .then(setIntegrations)
      .catch(() => setIntegrations(null));
  }, []);

  return (
    <PageShell
      eyebrow="Candidate"
      title="Job Match"
      description="Upload your resume to apply, track your application, see how well you match a job, and search live openings."
      actions={
        <Button asChild variant="outline">
          <Link to="/assistant">Ask the assistant</Link>
        </Button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ResumeCard resume={resume} maxMb={integrations?.max_upload_mb ?? 5} onChange={setResume} />
        <StatusCard resume={resume} onRefresh={load} />
      </div>
      <MatchCard hasResume={Boolean(resume)} />
      <JobSearchCard hasResume={Boolean(resume)} configured={integrations?.job_search ?? null} />
    </PageShell>
  );
}

function ResumeCard({
  resume,
  maxMb,
  onChange,
}: {
  resume: PortalResume | null | undefined;
  maxMb: number;
  onChange: (resume: PortalResume | null) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<"file" | "builder" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const upload = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) {
      toast.error("Upload a PDF, DOCX or TXT file.");
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      toast.error(`Files must be ${maxMb} MB or smaller.`);
      return;
    }
    setUploading(true);
    try {
      const result = await recruitingApi.uploadMyResume(file);
      onChange(result.resume);
      toast.success(
        result.outcome === "created" ? "Resume uploaded - you have applied" : "Resume updated",
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Upload failed."));
    } finally {
      setUploading(false);
    }
  };

  const viewFile = async () => {
    if (!resume) return;
    setBusy("file");
    try {
      const { blob } = await recruitingApi.myResumeFile();
      if (!((blob.type.includes("pdf") || blob.type.startsWith("text/")) && openBlob(blob))) {
        saveBlob(blob, resume.original_filename || "resume");
      }
    } catch (err) {
      toast.error(getApiErrorMessage(await readBlobError(err), "Could not open the file."));
    } finally {
      setBusy(null);
    }
  };

  const openInBuilder = async () => {
    setBusy("builder");
    try {
      const { resume_id } = await recruitingApi.myResumeToBuilder();
      toast.success("Your resume was imported into the Builder");
      window.location.assign(`/resume-builder?resume=${resume_id}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not open the resume in the Builder."));
      setBusy(null);
    }
  };

  const remove = async () => {
    try {
      await recruitingApi.deleteMyResume();
      onChange(null);
      setConfirmDelete(false);
      toast.success("Your resume and application were removed");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not delete your resume."));
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="my-resume-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="my-resume-heading" className="font-display text-lg font-bold">
          Your resume
        </h2>
        {resume && (
          <span className="text-xs text-muted-foreground">
            Updated {formatDate(resume.updated_at)}
          </span>
        )}
      </div>
      {resume === undefined ? (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <>
          {resume && (
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-lg font-semibold">{resume.name || "Name not detected"}</p>
                <p className="text-sm text-muted-foreground">
                  {[resume.email, resume.phone, resume.location].filter(Boolean).join(" · ") ||
                    "No contact details found"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[
                    resume.qualification,
                    resume.experience_months ? `${resume.experience_years} years experience` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Skills we found
                </p>
                <SkillChips skills={resume.skills} limit={20} />
              </div>
              {resume.parse_warnings.length > 0 && (
                <ul className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">
                  {resume.parse_warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void openInBuilder()} disabled={busy !== null}>
                  {busy === "builder" ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  Open in Builder
                </Button>
                <Button variant="outline" onClick={() => void viewFile()} disabled={busy !== null}>
                  {busy === "file" ? <Loader2 className="animate-spin" /> : <FileText />}
                  View file
                </Button>
                <Button
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 />
                  Withdraw
                </Button>
              </div>
            </div>
          )}
          <div className="mt-5">
            <FileDropzone
              accept=".pdf,.docx,.txt"
              disabled={uploading}
              hint={
                uploading
                  ? "Uploading and parsing..."
                  : `${resume ? "Upload a new file to replace your resume. " : ""}PDF, DOCX or TXT up to ${maxMb} MB`
              }
              onFiles={(files) => void upload(files)}
            />
          </div>
        </>
      )}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Withdraw your application?</DialogTitle>
            <DialogDescription>
              Your resume file and the details extracted from it will be deleted, and recruiters
              will no longer see your application.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void remove()}>
              <Trash2 />
              Withdraw and delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function StatusCard({
  resume,
  onRefresh,
}: {
  resume: PortalResume | null | undefined;
  onRefresh: () => void;
}) {
  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="status-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="status-heading" className="font-display text-lg font-bold">
          Application status
        </h2>
        <Button
          size="icon"
          variant="ghost"
          onClick={onRefresh}
          aria-label="Refresh application status"
        >
          <RefreshCw />
        </Button>
      </div>
      {resume === undefined ? (
        <Skeleton className="mt-4 h-24 w-full" />
      ) : resume ? (
        <div className="mt-4 space-y-3">
          <StatusBadge status={resume.status} label={resume.status_label} />
          <p className="text-sm leading-6">{resume.status_message}</p>
          {resume.status_updated_at && (
            <p className="text-xs text-muted-foreground">
              Last change {formatDate(resume.status_updated_at)}
            </p>
          )}
          <ol className="mt-2 grid grid-cols-3 gap-2 text-center text-[0.7rem] font-semibold uppercase tracking-wider">
            {[
              ["Received", true],
              ["In review", resume.status !== "new"],
              [
                resume.status === "rejected" ? "Closed" : "Shortlisted",
                resume.status === "shortlisted" || resume.status === "rejected",
              ],
            ].map(([label, done]) => (
              <li
                key={String(label)}
                className={`rounded-md border px-2 py-2 ${done ? "border-accent/40 bg-accent/10 text-foreground" : "border-border text-muted-foreground"}`}
              >
                {String(label)}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="mt-4">
          <EmptyState
            icon={<Briefcase className="h-5 w-5" />}
            title="No application yet"
            message="Upload your resume to apply. Recruiters will review it and your status will show here."
          />
        </div>
      )}
    </section>
  );
}

function MatchCard({ hasResume }: { hasResume: boolean }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<MatchResult | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (description.trim().length < 30) {
      toast.error("Paste the full job description (at least 30 characters).");
      return;
    }
    setLoading(true);
    try {
      setResult(await recruitingApi.matchJob(description.trim(), title.trim()));
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not compare your resume."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="match-heading">
      <div className="flex items-center gap-3">
        <span className="toon-icon">
          <Target className="h-5 w-5" />
        </span>
        <div>
          <h2 id="match-heading" className="font-display text-lg font-bold">
            Match your resume to a job
          </h2>
          <p className="text-sm text-muted-foreground">
            The same scoring recruiters use, explained part by part.
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <form onSubmit={(event) => void submit(event)} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="match-title">Job title (optional)</Label>
            <Input id="match-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="match-description">Job description</Label>
            <Textarea
              id="match-description"
              rows={8}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="resize-y"
              placeholder="Paste a job description you are interested in."
            />
          </div>
          <Button type="submit" disabled={loading || !hasResume}>
            {loading ? <Loader2 className="animate-spin" /> : <Target />}
            {loading ? "Comparing..." : "Check my match"}
          </Button>
          {!hasResume && <p className="text-xs text-muted-foreground">Upload your resume first.</p>}
        </form>
        <div>
          {result ? (
            <div className="space-y-4 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Match score</p>
                  <p className="font-display text-4xl font-bold tabular-nums">
                    {result.score.toFixed(1)}%
                  </p>
                </div>
                <p className="text-right text-xs text-muted-foreground">
                  {result.job.title || "Job"}
                  {result.job.location ? ` · ${result.job.location}` : ""}
                  {result.job.required_years ? ` · ${result.job.required_years}+ yrs` : ""}
                </p>
              </div>
              <ScoreBreakdown components={result.components} />
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Skills you have
                </p>
                <SkillChips skills={result.matched_skills} variant="success" limit={20} />
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Skills to add or highlight
                </p>
                <SkillChips skills={result.missing_skills} variant="warning" limit={20} />
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<Target className="h-5 w-5" />}
              title="No comparison yet"
              message="Your score, matched skills and missing skills will appear here."
            />
          )}
        </div>
      </div>
    </section>
  );
}

function JobSearchCard({
  hasResume,
  configured,
}: {
  hasResume: boolean;
  configured: boolean | null;
}) {
  const [params, setParams] = useState({ title: "", skills: "", location: "" });
  const [jobs, setJobs] = useState<JobListing[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const boardLinks = jobBoardLinks(params.title.trim() || params.skills, params.location);

  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!params.title.trim() && !params.skills.trim()) {
      setError("Enter a job title or at least one skill.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await recruitingApi.searchJobs(params);
      setJobs(result.results);
    } catch (err) {
      setError(getApiErrorMessage(err, "Job search failed."));
      setJobs(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="search-heading">
      <div className="flex items-center gap-3">
        <span className="toon-icon">
          <Search className="h-5 w-5" />
        </span>
        <div>
          <h2 id="search-heading" className="font-display text-lg font-bold">
            Search live jobs
          </h2>
          <p className="text-sm text-muted-foreground">
            Live openings from free job boards, each scored against your resume. For local roles,
            use the Naukri, LinkedIn, Indeed and Google Jobs links that appear under the form.
          </p>
        </div>
        <Button
          asChild
          size="sm"
          variant="outline"
          className="ml-auto hidden shrink-0 sm:inline-flex"
        >
          <Link to="/browse-jobs" search={{ tab: "live" }}>
            All live jobs with filters
          </Link>
        </Button>
      </div>
      {configured === false && (
        <p className="mt-4 rounded-md border border-border bg-secondary/40 p-3 text-sm text-muted-foreground">
          Live job search is turned off on this server. You can still compare your resume with any
          job description above.
        </p>
      )}
      <form
        onSubmit={(event) => void search(event)}
        className="mt-4 grid gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end"
      >
        {(
          [
            ["title", "Job title", "e.g. Software Engineer"],
            ["skills", "Skills", "e.g. Python, SQL"],
            ["location", "Location", "e.g. Bangalore"],
          ] as const
        ).map(([key, label, placeholder]) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`search-${key}`}>{label}</Label>
            <Input
              id={`search-${key}`}
              value={params[key]}
              placeholder={placeholder}
              onChange={(e) => setParams((p) => ({ ...p, [key]: e.target.value }))}
              disabled={configured === false}
            />
          </div>
        ))}
        <Button type="submit" disabled={loading || configured === false}>
          {loading ? <Loader2 className="animate-spin" /> : <Search />}
          Search
        </Button>
      </form>
      {boardLinks.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Search this on:</span>
          {boardLinks.map((link) => (
            <a
              key={link.name}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 font-medium transition-colors hover:border-primary hover:text-primary"
            >
              {link.name}
              <ExternalLink className="h-3 w-3" />
            </a>
          ))}
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {jobs && (
        <div className="mt-5">
          {jobs.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="h-5 w-5" />}
              title="No openings found"
              message="Try a broader title, fewer skills or another location."
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {jobs.map((job) => (
                <li key={job.id || job.url} className="toon toon-hover flex flex-col p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold">{job.title}</h3>
                      <p className="text-sm text-muted-foreground">
                        {job.company || "Company not listed"}
                        {job.source && (
                          <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[0.65rem]">
                            via {job.source}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5" />
                        {job.location || "Location not listed"}
                        {job.created ? ` · ${formatDate(job.created)}` : ""}
                      </p>
                    </div>
                    {job.match && <ScoreMeter score={job.match.score} />}
                  </div>
                  <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">
                    {job.description}
                  </p>
                  {job.match && job.match.matched_skills.length > 0 && (
                    <div className="mt-3">
                      <SkillChips skills={job.match.matched_skills} variant="success" limit={6} />
                    </div>
                  )}
                  {!hasResume && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Upload your resume to see your match score.
                    </p>
                  )}
                  {job.url && (
                    <Button asChild size="sm" variant="outline" className="mt-4 self-start">
                      <a href={job.url} target="_blank" rel="noopener noreferrer">
                        View job
                        <ExternalLink />
                      </a>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
