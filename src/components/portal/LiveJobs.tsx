import { useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Wallet,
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
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows, Pager } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { usePersistentState } from "@/components/portal/persist";
import { portalApi, type LiveJob, type LiveJobResults } from "@/lib/portalApi";
import { jobBoardLinks } from "@/lib/jobLinks";
import { formatLiveSalary, placeLabel } from "@/lib/liveJobs";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const EMPTY = {
  q: "",
  location: "",
  category: "",
  level: "",
  work_mode: "",
  employment_type: "",
  /** "" = the platform default, "any" = no country filter. */
  country: "",
  sort: "relevance",
};

const LEVELS: Record<string, string> = {
  entry: "Entry level",
  mid: "Mid level",
  senior: "Senior",
  lead: "Lead or manager",
  any: "Any level",
};
const MODES: Record<string, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On site" };
const TYPES: Record<string, string> = {
  full_time: "Full time",
  part_time: "Part time",
  contract: "Contract",
  internship: "Internship",
  other: "Other",
};

const options = (values: string[], labels: Record<string, string>) =>
  values.map((value) => ({ value, label: labels[value] ?? value }));

export function LiveJobs() {
  const [filters, setFilters] = usePersistentState("live-jobs", EMPTY);
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState(1);
  const [savedOnly, setSavedOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<LiveJob | null>(null);
  const { data, setData, error, loading, reload } = useLoad<LiveJobResults>(
    () => portalApi.liveJobs({ ...filters, page, page_size: PAGE_SIZE }),
    [filters, page],
  );
  const saved = useLoad(() => portalApi.savedLiveJobs(), []);
  const savedIds = new Set((saved.data?.results ?? []).map((job) => job.id));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSavedOnly(false);
    setFilters(draft);
  };
  const choose = (key: keyof typeof EMPTY, value: string) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    setFilters(next);
    setPage(1);
  };
  const refresh = async () => {
    setRefreshing(true);
    try {
      setData(await portalApi.liveJobs({ ...filters, page, page_size: PAGE_SIZE, refresh: 1 }));
      toast.success("Fetched the latest listings");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not refresh the listings."));
    } finally {
      setRefreshing(false);
    }
  };
  const toggleSave = async (job: LiveJob) => {
    const isSaved = savedIds.has(job.id);
    try {
      if (isSaved) await portalApi.unsaveLiveJob(job.id);
      else await portalApi.saveLiveJob(job);
      toast.success(isSaved ? "Removed from saved jobs" : "Saved. Find it under Saved jobs.");
      void saved.reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update saved jobs."));
    }
  };

  const active = Object.entries(filters).filter(
    ([key, value]) => value && key !== "sort" && key !== "country",
  ).length;
  const countryLabel = data ? data.country || "any country" : "";
  const facets = data?.facets;
  const list = savedOnly ? (saved.data?.results ?? []) : (data?.results ?? []);

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="toon space-y-4 p-4 sm:p-5" aria-label="Live job filters">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search live jobs"
              placeholder="Job title, skill or company"
              value={draft.q}
              onChange={(e) => setDraft({ ...draft, q: e.target.value })}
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
            onClick={() => setSavedOnly((value) => !value)}
          >
            <BookmarkCheck /> Saved jobs
            {saved.data && saved.data.results.length > 0 && ` (${saved.data.results.length})`}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refresh()}
            disabled={refreshing || loading}
            aria-label="Refresh listings"
          >
            <RefreshCw className={cn(refreshing && "animate-spin")} /> Refresh
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="lj-location" className="text-xs text-muted-foreground">
              Location
            </Label>
            <Input
              id="lj-location"
              placeholder="e.g. India, Europe, Berlin"
              value={draft.location}
              onChange={(e) => setDraft({ ...draft, location: e.target.value })}
            />
          </div>
          <FilterSelect
            id="lj-country"
            label="Country"
            value={draft.country}
            allLabel={`Default${data?.default_country ? ` (${data.default_country})` : ""}`}
            options={[
              { value: "any", label: "Any country" },
              ...(data?.countries ?? []).map((name) => ({ value: name, label: name })),
            ]}
            onChange={(value) => choose("country", value)}
          />
          <FilterSelect
            id="lj-category"
            label="Category"
            value={draft.category}
            options={(facets?.categories ?? []).map((name) => ({ value: name, label: name }))}
            onChange={(value) => choose("category", value)}
          />
          <FilterSelect
            id="lj-level"
            label="Experience level"
            value={draft.level}
            options={options(facets?.levels ?? Object.keys(LEVELS), LEVELS)}
            onChange={(value) => choose("level", value)}
          />
          <FilterSelect
            id="lj-mode"
            label="Remote, hybrid or on site"
            value={draft.work_mode}
            options={options(facets?.work_modes ?? Object.keys(MODES), MODES)}
            onChange={(value) => choose("work_mode", value)}
          />
          <FilterSelect
            id="lj-type"
            label="Employment type"
            value={draft.employment_type}
            options={options(facets?.employment_types ?? Object.keys(TYPES), TYPES)}
            onChange={(value) => choose("employment_type", value)}
          />
          <FilterSelect
            id="lj-sort"
            label="Sort by"
            value={draft.sort === "relevance" ? "" : draft.sort}
            allLabel="Most relevant"
            options={[{ value: "newest", label: "Newest first" }]}
            onChange={(value) => choose("sort", value || "relevance")}
          />
          {active > 0 && (
            <div className="flex items-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const next = { ...EMPTY, country: filters.country, sort: filters.sort };
                  setDraft(next);
                  setFilters(next);
                  setPage(1);
                }}
              >
                <X /> Clear filters ({active})
              </Button>
            </div>
          )}
        </div>
      </form>

      {data && !savedOnly && <SourceStatus data={data} />}

      {savedOnly ? (
        saved.error ? (
          <ErrorNote message={saved.error} onRetry={() => void saved.reload()} />
        ) : saved.loading && !saved.data ? (
          <LoadingRows rows={3} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<Bookmark className="h-5 w-5" />}
            title="No saved jobs from job boards"
            message="Use the bookmark on any listing to keep it here."
          />
        ) : (
          <JobGrid jobs={list} savedIds={savedIds} onSave={toggleSave} onOpen={setOpen} />
        )
      ) : error ? (
        <ErrorNote message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" /> Fetching live listings from the job
            boards...
          </p>
          <LoadingRows rows={4} />
        </div>
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Globe className="h-5 w-5" />}
          title="No live jobs match"
          message={
            active
              ? "Try fewer filters, a broader search or another country."
              : `The job boards returned nothing for ${countryLabel}. Try another country or search.`
          }
          action={<BoardLinks query={filters.q} place={data.country} />}
        />
      ) : (
        data && (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {data.count} live {data.count === 1 ? "job" : "jobs"} for {countryLabel}
              {loading && <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin" />}
            </p>
            <JobGrid jobs={data.results} savedIds={savedIds} onSave={toggleSave} onOpen={setOpen} />
            <Pager page={page} count={data.count} pageSize={PAGE_SIZE} onPage={setPage} />
            <div className="toon flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="text-muted-foreground">
                LinkedIn, Naukri, Indeed and Google Jobs offer no public API. Search them directly:
              </span>
              <BoardLinks query={filters.q} place={data.country} />
            </div>
          </>
        )
      )}

      {open && (
        <LiveJobDialog
          job={open}
          saved={savedIds.has(open.id)}
          onSave={() => void toggleSave(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function SourceStatus({ data }: { data: LiveJobResults }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Job board status">
      {data.sources.map((source) => {
        const failed = !source.ok && !source.skipped;
        const title = source.error ? `${source.name}: ${source.error}` : source.note || source.name;
        return (
          <li key={source.key}>
            <Badge
              variant={failed ? "destructive" : source.skipped ? "outline" : "secondary"}
              title={title}
            >
              {failed ? (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              ) : source.skipped ? (
                <X className="h-3 w-3" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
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

function BoardLinks({ query, place }: { query: string; place: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {jobBoardLinks(query || "jobs", place).map((board) => (
        <Button key={board.name} asChild size="sm" variant="outline">
          <a href={board.url} target="_blank" rel="noopener noreferrer">
            {board.name} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      ))}
    </div>
  );
}

function JobGrid({
  jobs,
  savedIds,
  onSave,
  onOpen,
}: {
  jobs: LiveJob[];
  savedIds: Set<string>;
  onSave: (job: LiveJob) => Promise<void>;
  onOpen: (job: LiveJob) => void;
}) {
  return (
    <ul className="grid gap-4 lg:grid-cols-2">
      {jobs.map((job) => (
        <li key={job.id}>
          <LiveJobCard
            job={job}
            saved={savedIds.has(job.id)}
            onSave={() => void onSave(job)}
            onOpen={() => onOpen(job)}
          />
        </li>
      ))}
    </ul>
  );
}

function LiveJobCard({
  job,
  saved,
  onSave,
  onOpen,
}: {
  job: LiveJob;
  saved: boolean;
  onSave: () => void;
  onOpen: () => void;
}) {
  const salary = formatLiveSalary(job);
  return (
    <article className="toon toon-hover flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-snug">{job.title}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{job.company || "Company not given"}</span>
          </p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-pressed={saved}
          aria-label={saved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`}
          onClick={onSave}
        >
          {saved ? (
            <BookmarkCheck className="h-4 w-4 text-primary" />
          ) : (
            <Bookmark className="h-4 w-4" />
          )}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Badge variant={job.work_mode === "remote" ? "default" : "secondary"}>
          {job.work_mode === "remote" ? (
            <Globe className="h-3 w-3" aria-hidden="true" />
          ) : (
            <MapPin className="h-3 w-3" aria-hidden="true" />
          )}
          {placeLabel(job)}
        </Badge>
        <Badge variant="outline">via {job.source}</Badge>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {job.employment_label && (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {job.employment_label}
            {job.experience_label && job.experience_label !== "Any level"
              ? ` · ${job.experience_label}`
              : ""}
          </span>
        )}
        {salary && (
          <span className="inline-flex items-center gap-1">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            {salary}
          </span>
        )}
        {job.category && <span>{job.category}</span>}
      </div>
      {job.excerpt && (
        <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">{job.excerpt}</p>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
        <span className="text-xs text-muted-foreground">
          {job.created ? `Posted ${relativeTime(job.created)}` : "Recently posted"}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onOpen}>
            Details
          </Button>
          {job.url && (
            <Button asChild size="sm">
              <a href={job.url} target="_blank" rel="noopener noreferrer">
                Apply now <ExternalLink />
              </a>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

function LiveJobDialog({
  job,
  saved,
  onSave,
  onClose,
}: {
  job: LiveJob;
  saved: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const salary = formatLiveSalary(job);
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{job.title}</DialogTitle>
          <DialogDescription>
            {job.company || "Company not given"} · {placeLabel(job)} · via {job.source}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 rounded-lg bg-secondary/50 p-3 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Salary</p>
            <p className="font-medium">{salary || "Not listed"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Type</p>
            <p className="font-medium">{job.employment_label || "Not listed"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Level</p>
            <p className="font-medium">{job.experience_label || "Not listed"}</p>
          </div>
        </div>
        <p className="whitespace-pre-line text-sm text-muted-foreground">
          {job.description || job.excerpt || "The board did not include a description."}
        </p>
        {job.expires && (
          <p className="text-xs text-muted-foreground">
            Closes {new Date(job.expires).toLocaleDateString()}
          </p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="outline" onClick={onSave} aria-pressed={saved}>
            {saved ? <BookmarkCheck /> : <Bookmark />} {saved ? "Saved" : "Save"}
          </Button>
          {job.url && (
            <Button asChild>
              <a href={job.url} target="_blank" rel="noopener noreferrer">
                Apply on {job.source} <ExternalLink />
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
