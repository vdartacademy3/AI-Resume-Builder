import { useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  ExternalLink,
  Globe,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, SkillChips } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { useAuth } from "@/lib/auth";
import {
  portalApi,
  type ExternalCandidate,
  type ExternalSearchInput,
  type ExternalSource,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";

const LINK_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  github: "GitHub",
  twitter: "Twitter",
  facebook: "Facebook",
  website: "Website",
};

const EMPTY_FORM = {
  title: "",
  skills: "",
  location: "",
  min_years: "",
  education: "",
  keywords: "",
};

/** One live search across every enabled source (GitHub, GitLab, Stack Overflow, ORCID), merged.
 *  Nothing here is stored or invented. */
export function ExternalCandidates() {
  const { role } = useAuth();
  const providers = useLoad(() => portalApi.externalProviders(), []);
  const [form, setForm] = useState(EMPTY_FORM);
  const [query, setQuery] = useState<Omit<ExternalSearchInput, "provider"> | null>(null);
  const [results, setResults] = useState<ExternalCandidate[]>([]);
  const [sources, setSources] = useState<ExternalSource[]>([]);
  const [nextPage, setNextPage] = useState("");
  const [searching, setSearching] = useState<"new" | "more" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const enabled = providers.data?.enabled ?? true;
  const usable = (providers.data?.providers ?? []).filter(
    (p) => p.configured && p.enabled !== false,
  );

  const run = async (input: Omit<ExternalSearchInput, "provider">, append: boolean) => {
    setSearching(append ? "more" : "new");
    setError(null);
    try {
      const found = await portalApi.externalSearchAll(input);
      setResults((current) => (append ? [...current, ...found.results] : found.results));
      setSources(found.sources);
      setNextPage(found.next_page);
    } catch (problem) {
      setError(getApiErrorMessage(problem, "The search failed."));
      if (!append) {
        setResults([]);
        setSources([]);
      }
    } finally {
      setSearching(null);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      title: form.title.trim(),
      skills: form.skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      location: form.location.trim(),
      min_years: Number(form.min_years) || 0,
      education: form.education.trim(),
      keywords: form.keywords.trim(),
    };
    setQuery(input);
    void run(input, false);
  };

  if (providers.data && (!enabled || usable.length === 0)) {
    return (
      <EmptyState
        icon={<Globe className="h-5 w-5" />}
        title="No external source is available"
        message={
          !enabled
            ? "External candidate search has been turned off by an administrator."
            : role === "admin"
              ? "Turn a source on, or set GITLAB_TOKEN, under Admin Portal > API Integrations."
              : "An administrator needs to turn on an external source under API Integrations."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {providers.error && (
        <ErrorNote message={providers.error} onRetry={() => void providers.reload()} />
      )}

      <form onSubmit={submit} className="toon space-y-4 p-5" aria-label="External candidate search">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["title", "Role or field", "e.g. Civil Engineer, Data Analyst"],
              ["skills", "Skills (comma separated)", "e.g. AutoCAD, SQL"],
              ["location", "Location", "e.g. Chennai"],
              ["education", "Education or qualification", "e.g. B.E., MBA"],
              ["keywords", "Other keywords", "e.g. structural, banking"],
              ["min_years", "Minimum experience (years)", "e.g. 5"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`x-${key}`}>{label}</Label>
              <Input
                id={`x-${key}`}
                type={key === "min_years" ? "number" : "text"}
                min={key === "min_years" ? 0 : undefined}
                placeholder={placeholder}
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!enabled || searching !== null}>
            {searching === "new" ? <Loader2 className="animate-spin" /> : <Search />}
            Search all sources
          </Button>
          <p className="text-xs text-muted-foreground">
            One search of GitHub, GitLab, Stack Overflow and ORCID at once. ORCID covers every field
            (engineers, scientists, academics); the others are for software. Results are live and
            not saved; contact people in line with each source's terms.
          </p>
        </div>
      </form>

      {sources.length > 0 && <SourceStatus sources={sources} />}
      {error && <ErrorNote message={error} />}
      {searching === "new" && <LoadingRows rows={3} />}
      {query && searching !== "new" && !error && results.length === 0 && (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No external candidates found"
          message="Try fewer filters, a broader role or field, or another location."
        />
      )}
      {results.length > 0 && searching !== "new" && (
        <section className="space-y-3" aria-live="polite">
          <p className="text-sm text-muted-foreground">
            {results.length} {results.length === 1 ? "profile" : "profiles"} from{" "}
            {sources.filter((s) => s.ok).length} source
            {sources.filter((s) => s.ok).length === 1 ? "" : "s"}
          </p>
          <ul className="grid gap-4 lg:grid-cols-2">
            {results.map((candidate) => (
              <li key={candidate.id}>
                <CandidateCard candidate={candidate} />
              </li>
            ))}
          </ul>
          {nextPage && query && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                disabled={searching !== null}
                onClick={() => void run({ ...query, page_token: nextPage }, true)}
              >
                {searching === "more" && <Loader2 className="animate-spin" />}
                Load more
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** A status chip per external source: how many it returned, or why it did not run. */
function SourceStatus({ sources }: { sources: ExternalSource[] }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Source status">
      {sources.map((source) => {
        const failed = !source.ok && !source.skipped;
        const title = source.error || source.note || source.name;
        return (
          <li key={source.key}>
            <Badge
              variant={failed ? "destructive" : source.skipped ? "outline" : "secondary"}
              title={title}
            >
              {failed ? (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              ) : source.skipped ? (
                <Globe className="h-3 w-3" aria-hidden="true" />
              ) : (
                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
              )}
              {source.name}
              {failed ? " · unavailable" : source.skipped ? " · not used" : ` · ${source.count}`}
            </Badge>
            <span className="sr-only">{title}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Profile photo with the person's initial as a fallback when there is none or it fails. */
export function Avatar({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      <img
        src={url.includes("?") ? url : `${url}?s=88`}
        alt=""
        width={44}
        height={44}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-11 w-11 shrink-0 rounded-full bg-secondary object-cover"
      />
    );
  }
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">
      {(name || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

function CandidateCard({ candidate }: { candidate: ExternalCandidate }) {
  return (
    <article className="toon flex h-full flex-col p-5">
      <div className="flex items-start gap-3">
        <Avatar url={candidate.avatar_url} name={candidate.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{candidate.name || "Name not shared"}</h3>
            <Badge variant="outline">Source: {candidate.provider_name}</Badge>
            {candidate.open_to_work && <Badge variant="success">Open to work</Badge>}
          </div>
          {candidate.headline && <p className="text-sm">{candidate.headline}</p>}
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {candidate.company && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3 w-3" /> {candidate.company}
              </span>
            )}
            {candidate.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" /> {candidate.location}
              </span>
            )}
            {candidate.years_experience !== null && (
              <span>{candidate.years_experience} years experience</span>
            )}
          </p>
        </div>
      </div>
      {candidate.summary && (
        <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">{candidate.summary}</p>
      )}
      {candidate.education.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
          <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0" />{" "}
          {candidate.education.join(" · ")}
        </p>
      )}
      {candidate.skills.length > 0 && (
        <div className="mt-3">
          <SkillChips skills={candidate.skills} limit={10} />
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {Object.entries(candidate.links).map(([key, url]) => (
          <Button key={key} asChild size="sm" variant="outline">
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> {LINK_LABEL[key] ?? key}
            </a>
          </Button>
        ))}
        {candidate.email && (
          <Button asChild size="sm" variant="outline">
            <a href={`mailto:${candidate.email}`}>
              <Mail /> Email
            </a>
          </Button>
        )}
      </div>
      {!candidate.resume_available && candidate.provider === "github" && (
        <p className="mt-2 text-xs text-muted-foreground">
          GitHub does not provide resumes; use the profile and repositories.
        </p>
      )}
    </article>
  );
}
