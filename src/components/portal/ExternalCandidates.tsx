import { useEffect, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, SkillChips } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { useAuth } from "@/lib/auth";
import { portalApi, type ExternalCandidate, type ExternalSearchInput } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

const LINK_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  github: "GitHub",
  twitter: "Twitter",
  facebook: "Facebook",
  website: "Website",
};

/** Live search of authorised external sources (GitHub). Nothing here is stored or invented. */
export function ExternalCandidates() {
  const { role } = useAuth();
  const providers = useLoad(() => portalApi.externalProviders(), []);
  const [provider, setProvider] = useState("");
  const [form, setForm] = useState({
    title: "",
    skills: "",
    location: "",
    min_years: "",
    education: "",
    keywords: "",
  });
  const [sort, setSort] = useState<"" | "followers">("");
  const [openOnly, setOpenOnly] = useState(false);
  const [partial, setPartial] = useState(false);
  const [query, setQuery] = useState<ExternalSearchInput | null>(null);
  const [results, setResults] = useState<ExternalCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [nextPage, setNextPage] = useState("");
  const [searching, setSearching] = useState<"new" | "more" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const list = providers.data?.providers ?? [];
    if (!provider && list.length) {
      setProvider((list.find((p) => p.configured && p.enabled !== false) ?? list[0]).key);
    }
  }, [providers.data, provider]);

  const selected = providers.data?.providers.find((p) => p.key === provider);
  const enabled = providers.data?.enabled ?? true;
  const usable = (providers.data?.providers ?? []).filter(
    (p) => p.configured && p.enabled !== false,
  );
  const selectedReady = Boolean(selected?.configured && selected.enabled !== false);

  const run = async (input: ExternalSearchInput, append: boolean) => {
    setSearching(append ? "more" : "new");
    setError(null);
    try {
      const found = await portalApi.externalSearch(input);
      setResults((current) => (append ? [...current, ...found.results] : found.results));
      setTotal(found.total);
      setNextPage(found.next_page);
      setPartial(Boolean(found.partial));
    } catch (problem) {
      setError(getApiErrorMessage(problem, "The search failed."));
      if (!append) setResults([]);
    } finally {
      setSearching(null);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const input: ExternalSearchInput = {
      provider,
      title: form.title.trim(),
      skills: form.skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      location: form.location.trim(),
      min_years: Number(form.min_years) || 0,
      education: form.education.trim(),
      keywords: form.keywords.trim(),
      sort,
      open_to_work_only: openOnly,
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
              ? "Set GITHUB_TOKEN in .env, or turn GitHub back on under API Integrations."
              : "An administrator needs to set up or turn on an external source (GitHub) under API Integrations."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {providers.error && (
        <ErrorNote message={providers.error} onRetry={() => void providers.reload()} />
      )}

      <section aria-label="Choose a source" className="grid gap-3 md:grid-cols-2">
        {providers.loading && !providers.data ? (
          <LoadingRows rows={1} />
        ) : (
          providers.data?.providers.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setProvider(p.key)}
              aria-pressed={provider === p.key}
              className={cn(
                "toon toon-hover p-4 text-left",
                provider === p.key && "ring-2 ring-primary",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold">
                  <Globe className="h-4 w-4 text-primary" /> {p.name}
                </span>
                {p.enabled === false ? (
                  <Badge variant="secondary">Turned off</Badge>
                ) : p.configured ? (
                  <Badge variant="success">
                    <BadgeCheck className="h-3 w-3" /> Connected
                  </Badge>
                ) : (
                  <Badge variant="outline">Not configured</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
              {p.key === "github" && p.configured && !p.credential_set && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  Running without a token: GitHub allows only a few searches per hour.
                </p>
              )}
            </button>
          ))
        )}
      </section>

      {selected && !selected.configured && selected.enabled !== false && (
        <div className="toon flex items-start gap-3 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            {selected.name} needs an API key.{" "}
            {role === "admin" ? "Set" : "Ask an administrator to set"}{" "}
            <code className="rounded bg-secondary px-1">{selected.credential}</code> in the server's
            environment and restart it.{" "}
            <a
              href={selected.docs}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              Provider documentation
            </a>
          </p>
        </div>
      )}

      <form onSubmit={submit} className="toon space-y-4 p-5" aria-label="External search filters">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["title", "Job title", "e.g. Business Analyst"],
              ["skills", "Skills (comma separated)", "e.g. SQL, JIRA"],
              ["location", "Location", "e.g. Chennai"],
              ["min_years", "Minimum experience (years)", "e.g. 5"],
              ["education", "Education (school or degree)", "e.g. Anna University"],
              ["keywords", "Other keywords", "e.g. banking"],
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
        {provider === "github" && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
            <label className="flex items-center gap-2">
              <span>Sort by</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as "" | "followers")}
                className="rounded-md border border-input bg-background px-2 py-1.5"
              >
                <option value="">Best match</option>
                <option value="followers">Most followed first</option>
              </select>
            </label>
            <div className="flex items-center gap-2">
              <Checkbox
                id="x-open"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
              />
              <label htmlFor="x-open">Only people open to work (marked hireable)</label>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!enabled || !selectedReady || searching !== null}>
            {searching === "new" ? <Loader2 className="animate-spin" /> : <Search />}
            Search {selected?.name ?? ""}
          </Button>
          <p className="text-xs text-muted-foreground">
            Results come live from the provider and are not saved on this platform. Contact
            candidates in line with the provider's terms and privacy rules.
          </p>
        </div>
      </form>

      {error && <ErrorNote message={error} />}
      {searching === "new" && <LoadingRows rows={3} />}
      {query && searching !== "new" && !error && results.length === 0 && (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No external candidates found"
          message="Try fewer filters, a broader title or another location."
        />
      )}
      {results.length > 0 && searching !== "new" && (
        <section className="space-y-3" aria-live="polite">
          <p className="text-sm text-muted-foreground">
            Showing {results.length} of {total.toLocaleString()} matching profiles from{" "}
            <strong>{selected?.name}</strong>
            {openOnly && " (only people open to work are shown, so a page can have fewer)"}
          </p>
          {partial && (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              The provider's rate limit was reached, so this page is incomplete. Wait a minute and
              load more.
            </p>
          )}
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
