import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import {
  Briefcase,
  CalendarCheck,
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
import { EmptyState, FilterSelect, SkillChips } from "@/components/recruiting/widgets";
import { ApplicationBadge, ErrorNote, LoadingRows, Pager, TabBar } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { usePersistentState } from "@/components/portal/persist";
import { Avatar, ExternalCandidates } from "@/components/portal/ExternalCandidates";
import { openBlob, saveBlob } from "@/lib/download";
import { AVAILABILITY, portalApi, type DirectoryCandidate } from "@/lib/portalApi";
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
          ? "Real public profiles from external sources. They are fetched live and are not stored on the platform."
          : "Job seekers who registered on AI Resume Hub, with their profile and latest resume."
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

const EMPTY = { search: "", skill: "", location: "", availability: "", min_experience: "" };

function InternalCandidates() {
  const [filters, setFilters] = usePersistentState("browse-candidates", EMPTY);
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.candidates({ ...filters, page }),
    [filters, page],
  );
  const active = Object.values(filters).filter(Boolean).length;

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
                setDraft(EMPTY);
                setFilters(EMPTY);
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
              ["skill", "Skill", "e.g. SQL"],
              ["location", "Location", "e.g. Chennai"],
              ["min_experience", "Minimum experience (years)", "e.g. 3"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`bc-${key}`} className="text-xs text-muted-foreground">
                {label}
              </Label>
              <Input
                id={`bc-${key}`}
                type={key === "min_experience" ? "number" : "text"}
                min={key === "min_experience" ? 0 : undefined}
                placeholder={placeholder}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </div>
          ))}
          <FilterSelect
            id="bc-availability"
            label="Availability"
            value={draft.availability}
            options={AVAILABILITY}
            onChange={(value) => {
              const next = { ...draft, availability: value };
              setDraft(next);
              setFilters(next);
              setPage(1);
            }}
          />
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
      {open !== null && <CandidateDialog id={open} onClose={() => setOpen(null)} />}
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
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{candidate.name}</h3>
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

function CandidateDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error, loading, reload } = useLoad(() => portalApi.candidate(id), [id]);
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
              <DialogDescription>
                {[data.preferred_role || data.headline, data.location, data.availability_label]
                  .filter(Boolean)
                  .join(" · ") || "Registered candidate"}
              </DialogDescription>
            </DialogHeader>
            <Contact candidate={data} />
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
