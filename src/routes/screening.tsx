import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  History,
  Loader2,
  Mail,
  Search,
  Star,
  StarOff,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { toast } from "sonner";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import {
  EmptyState,
  FilterSelect,
  ScoreBreakdown,
  ScoreMeter,
  SkillChips,
  StatusBadge,
} from "@/components/recruiting/widgets";
import {
  JOB_TYPES,
  SCREEN_SELECTION_KEY,
  SOURCES,
  formatDate,
} from "@/components/recruiting/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { saveBlob } from "@/lib/download";
import { getApiErrorMessage } from "@/lib/resumeApi";
import {
  readBlobError,
  recruitingApi,
  type EmailResult,
  type EmailTemplate,
  type ScreeningPayload,
  type ScreeningResult,
  type ScreeningRun,
} from "@/lib/recruitingApi";

export const Route = createFileRoute("/screening")({
  component: () => (
    <RoleGate require="recruiter">
      <ScreeningPage />
    </RoleGate>
  ),
});

function readSelection(): number[] {
  try {
    const raw = window.sessionStorage.getItem(SCREEN_SELECTION_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === "number") : [];
  } catch {
    return [];
  }
}

const EMPTY_FORM = {
  job_title: "",
  job_description: "",
  job_location: "",
  job_type: "Full-time",
  source: "CEIPAL",
  client_manager: "",
  client_lead: "",
};

function ScreeningPage() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [selection, setSelection] = useState<number[]>(readSelection);
  const [includeRejected, setIncludeRejected] = useState(false);
  const [running, setRunning] = useState(false);
  const [runs, setRuns] = useState<ScreeningRun[] | null>(null);
  const [payload, setPayload] = useState<ScreeningPayload | null>(null);
  const [loadingRun, setLoadingRun] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadRuns = useCallback(() => {
    recruitingApi
      .listRuns()
      .then(setRuns)
      .catch((err) => {
        setRuns([]);
        toast.error(getApiErrorMessage(err, "Could not load previous screenings."));
      });
  }, []);

  useEffect(() => loadRuns(), [loadRuns]);

  const clearSelection = () => {
    setSelection([]);
    try {
      window.sessionStorage.removeItem(SCREEN_SELECTION_KEY);
    } catch {
      /* ignore */
    }
  };

  const run = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.job_description.trim().length < 30) {
      setFormError("Paste the full job description (at least 30 characters).");
      return;
    }
    setFormError(null);
    setRunning(true);
    try {
      const result = await recruitingApi.createRun({
        ...form,
        resume_ids: selection.length ? selection : undefined,
        include_rejected: includeRejected,
      });
      setPayload(result);
      clearSelection();
      toast.success(
        `Ranked ${result.run.result_count} candidate(s) for ${result.run.job_title || "this job"}`,
      );
      loadRuns();
      window.setTimeout(
        () => document.getElementById("results")?.scrollIntoView({ behavior: "smooth" }),
        50,
      );
    } catch (err) {
      const message = getApiErrorMessage(err, "Screening failed.");
      setFormError(message);
      toast.error(message);
    } finally {
      setRunning(false);
    }
  };

  const openRun = async (id: number) => {
    setLoadingRun(true);
    try {
      setPayload(await recruitingApi.getRun(id));
      window.setTimeout(
        () => document.getElementById("results")?.scrollIntoView({ behavior: "smooth" }),
        50,
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not open the screening."));
    } finally {
      setLoadingRun(false);
    }
  };

  const deleteRun = async (id: number) => {
    try {
      await recruitingApi.deleteRun(id);
      toast.success("Screening deleted");
      if (payload?.run.id === id) setPayload(null);
      loadRuns();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not delete the screening."));
    }
  };

  const update =
    (key: keyof typeof EMPTY_FORM) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((current) => ({ ...current, [key]: event.target.value }));

  return (
    <PageShell
      eyebrow="Recruiting"
      title="Screening & shortlist"
      description="Rank the talent pool against a job description with an explainable match score, build the shortlist, export it and notify candidates."
      actions={
        <Button asChild variant="outline">
          <Link to="/talent-pool">Open talent pool</Link>
        </Button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="toon p-4 sm:p-6" aria-labelledby="jd-heading">
          <h2 id="jd-heading" className="font-display text-lg font-bold">
            Job description
          </h2>
          <form onSubmit={(event) => void run(event)} className="mt-4 space-y-4" noValidate>
            {selection.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                <span>
                  Screening <strong>{selection.length}</strong> selected candidate
                  {selection.length === 1 ? "" : "s"} from the talent pool.
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={clearSelection}>
                  Use whole pool
                </Button>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="jd-title">Job title</Label>
                <Input
                  id="jd-title"
                  value={form.job_title}
                  onChange={update("job_title")}
                  placeholder="Detected from the description if empty"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="jd-location">Job location</Label>
                <Input
                  id="jd-location"
                  value={form.job_location}
                  onChange={update("job_location")}
                  placeholder="e.g. Chennai or Remote"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="jd-description">Description</Label>
              <Textarea
                id="jd-description"
                value={form.job_description}
                onChange={update("job_description")}
                rows={9}
                placeholder="Paste the job description, including required skills and years of experience."
                aria-invalid={formError ? true : undefined}
                aria-describedby={formError ? "jd-error" : undefined}
                className="resize-y"
              />
              {formError && (
                <p id="jd-error" role="alert" className="text-xs text-destructive">
                  {formError}
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FilterSelect
                id="jd-type"
                label="Job type"
                value={form.job_type}
                allLabel="Not specified"
                options={JOB_TYPES.map((t) => ({ value: t, label: t }))}
                onChange={(value) => setForm((c) => ({ ...c, job_type: value }))}
              />
              <FilterSelect
                id="jd-source"
                label="Source"
                value={form.source}
                allLabel="Not specified"
                options={SOURCES.map((s) => ({ value: s, label: s }))}
                onChange={(value) => setForm((c) => ({ ...c, source: value }))}
              />
              <div className="space-y-1.5">
                <Label htmlFor="jd-manager" className="text-xs text-muted-foreground">
                  Client manager
                </Label>
                <Input
                  id="jd-manager"
                  value={form.client_manager}
                  onChange={update("client_manager")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="jd-lead" className="text-xs text-muted-foreground">
                  Client lead
                </Label>
                <Input id="jd-lead" value={form.client_lead} onChange={update("client_lead")} />
              </div>
            </div>
            <label
              htmlFor="include-rejected"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Checkbox
                id="include-rejected"
                checked={includeRejected}
                onChange={(event) => setIncludeRejected(event.target.checked)}
              />
              Include candidates marked "Not selected"
            </label>
            <Button type="submit" size="lg" disabled={running} className="w-full sm:w-auto">
              {running ? <Loader2 className="animate-spin" /> : <WandSparkles />}
              {running ? "Ranking candidates..." : "Rank candidates"}
            </Button>
          </form>
        </section>

        <section className="toon p-4 sm:p-6" aria-labelledby="runs-heading">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <h2 id="runs-heading" className="font-display text-lg font-bold">
              Previous screenings
            </h2>
          </div>
          <div className="mt-4">
            {runs === null ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={index} className="h-14 w-full" />
                ))}
              </div>
            ) : runs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No screenings yet. Your runs will be listed here.
              </p>
            ) : (
              <ul className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
                {runs.map((item) => (
                  <li
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                      payload?.run.id === item.id
                        ? "border-accent/40 bg-accent/10"
                        : "border-border hover:bg-secondary/40"
                    }`}
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => void openRun(item.id)}
                    >
                      <span className="block truncate text-sm font-semibold">
                        {item.job_title || "Untitled job"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(item.created_at)} · {item.result_count} ranked ·{" "}
                        {item.shortlisted_count} shortlisted
                      </span>
                    </button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete screening ${item.job_title}`}
                      onClick={() => void deleteRun(item.id)}
                    >
                      <Trash2 className="text-muted-foreground" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <div id="results" className="scroll-mt-24">
        {loadingRun ? (
          <div className="toon space-y-3 p-6">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : payload ? (
          <Results
            payload={payload}
            onChange={(next) => {
              setPayload(next);
              loadRuns();
            }}
          />
        ) : (
          <div className="toon p-6">
            <EmptyState
              icon={<WandSparkles className="h-5 w-5" />}
              title="No screening open"
              message="Paste a job description and select Rank candidates, or open a previous screening."
            />
          </div>
        )}
      </div>
    </PageShell>
  );
}

function Results({
  payload,
  onChange,
}: {
  payload: ScreeningPayload;
  onChange: (next: ScreeningPayload) => void;
}) {
  const { run, results } = payload;
  const [search, setSearch] = useState("");
  const [qualification, setQualification] = useState("");
  const [skill, setSkill] = useState("");
  const [minScore, setMinScore] = useState(0);
  const [onlyShortlisted, setOnlyShortlisted] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [range, setRange] = useState({ min: 0, max: 100, top: Math.min(10, results.length || 10) });
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<ScreeningResult | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);

  useEffect(() => {
    setSelected(new Set());
    setRange({ min: 0, max: 100, top: Math.min(10, results.length || 10) });
    // Reset selection only when a different run is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.id]);

  const qualifications = useMemo(
    () => [...new Set(results.map((r) => r.resume.qualification).filter(Boolean))].sort(),
    [results],
  );
  const skills = useMemo(
    () => [...new Set(results.flatMap((r) => r.resume.skills))].sort((a, b) => a.localeCompare(b)),
    [results],
  );

  const visible = results.filter((result) => {
    const r = result.resume;
    const term = search.trim().toLowerCase();
    if (term && ![r.name, r.email, r.phone].some((v) => v.toLowerCase().includes(term)))
      return false;
    if (qualification && r.qualification !== qualification) return false;
    if (skill && !r.skills.includes(skill)) return false;
    if (result.score < minScore) return false;
    if (onlyShortlisted && !result.shortlisted) return false;
    return true;
  });
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.id));
  const selectedResults = results.filter((r) => selected.has(r.id));

  const applyRange = async () => {
    if (range.min > range.max) {
      toast.error("The minimum score must not exceed the maximum.");
      return;
    }
    setBusy(true);
    try {
      const next = await recruitingApi.shortlistRange(run.id, range.min, range.max, range.top);
      onChange(next);
      toast.success(`Shortlist updated: ${next.changed ?? 0} candidate(s)`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not update the shortlist."));
    } finally {
      setBusy(false);
    }
  };

  const setShortlist = async (ids: number[], value: boolean) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      const next = await recruitingApi.setShortlisted(run.id, ids, value);
      onChange(next);
      toast.success(
        value
          ? `Shortlisted ${ids.length} candidate(s)`
          : `Removed ${ids.length} from the shortlist`,
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not update the shortlist."));
    } finally {
      setBusy(false);
    }
  };

  const exportRun = async (scope: "all" | "shortlisted" | "selected") => {
    try {
      const { blob, filename } = await recruitingApi.exportRun(
        run.id,
        scope,
        scope === "selected" ? [...selected] : [],
      );
      saveBlob(blob, filename);
      toast.success("Excel file downloaded");
    } catch (err) {
      toast.error(getApiErrorMessage(await readBlobError(err), "Could not export."));
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="results-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-primary">
            Results
          </p>
          <h2 id="results-heading" className="font-display text-xl font-bold">
            {run.job_title || "Untitled job"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {[
              run.job_location,
              run.job_type,
              run.source,
              run.required_years ? `${run.required_years}+ years` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
            {run.created_by ? ` · run by ${run.created_by}` : ""} · {formatDate(run.created_at)}
          </p>
          <div className="mt-2">
            <SkillChips skills={run.job_skills} limit={14} variant="outline" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{run.result_count} ranked</Badge>
          <Badge variant="success">
            <CheckCircle2 className="h-3 w-3" />
            {run.shortlisted_count} shortlisted
          </Badge>
          {run.top_score !== null && (
            <Badge variant="outline">Top score {run.top_score.toFixed(1)}%</Badge>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-4 rounded-lg border border-border bg-secondary/30 p-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <h3 className="text-sm font-semibold">Update shortlist</h3>
          <p className="text-xs text-muted-foreground">
            Shortlist the top candidates whose score falls within a range. This replaces the current
            shortlist for this job.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-3 sm:max-w-md">
            <NumberField
              id="min-score"
              label="Min score"
              value={range.min}
              min={0}
              max={100}
              onChange={(v) => setRange((r) => ({ ...r, min: v }))}
            />
            <NumberField
              id="max-score"
              label="Max score"
              value={range.max}
              min={0}
              max={100}
              onChange={(v) => setRange((r) => ({ ...r, max: v }))}
            />
            <NumberField
              id="top-n"
              label="Top N"
              value={range.top}
              min={1}
              max={Math.max(1, results.length)}
              onChange={(v) => setRange((r) => ({ ...r, top: v }))}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button onClick={() => void applyRange()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Star />}
            Update shortlist
          </Button>
          <Button
            variant="outline"
            onClick={() => void exportRun("shortlisted")}
            disabled={!run.shortlisted_count}
          >
            <Download />
            Shortlist Excel
          </Button>
          <Button variant="outline" onClick={() => void exportRun("all")}>
            <Download />
            All results
          </Button>
          <Button variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail />
            Email candidates
          </Button>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="space-y-1.5">
          <label htmlFor="result-search" className="text-xs font-medium text-muted-foreground">
            Search by name, email or phone
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="result-search"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="result-qualification"
          label="Qualification"
          value={qualification}
          options={qualifications.map((q) => ({ value: q, label: q }))}
          onChange={setQualification}
        />
        <FilterSelect
          id="result-skill"
          label="Skill"
          value={skill}
          options={skills.map((s) => ({ value: s, label: s }))}
          onChange={setSkill}
        />
        <NumberField
          id="result-min"
          label="Minimum score"
          value={minScore}
          min={0}
          max={100}
          onChange={setMinScore}
        />
      </div>
      <label
        htmlFor="only-shortlisted"
        className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Checkbox
          id="only-shortlisted"
          checked={onlyShortlisted}
          onChange={(e) => setOnlyShortlisted(e.target.checked)}
        />
        Show shortlisted only
      </label>

      {selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
          <Badge variant="secondary">{selected.size} selected</Badge>
          <Button size="sm" onClick={() => void setShortlist([...selected], true)} disabled={busy}>
            <Star />
            Shortlist
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void setShortlist([...selected], false)}
            disabled={busy}
          >
            <StarOff />
            Remove from shortlist
          </Button>
          <Button size="sm" variant="outline" onClick={() => void exportRun("selected")}>
            <Download />
            Export selected
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEmailOpen(true)}>
            <Mail />
            Email selected
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      <div className="mt-4 overflow-x-auto rounded-lg border border-border">
        {visible.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No candidates match the filters.
          </p>
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-secondary/60 text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <Checkbox
                    aria-label="Select all visible candidates"
                    checked={allVisibleSelected}
                    indeterminate={!allVisibleSelected && visible.some((r) => selected.has(r.id))}
                    onChange={() =>
                      setSelected((current) => {
                        const next = new Set(current);
                        visible.forEach((r) =>
                          allVisibleSelected ? next.delete(r.id) : next.add(r.id),
                        );
                        return next;
                      })
                    }
                  />
                </th>
                <th className="px-3 py-2.5 font-medium">Rank</th>
                <th className="px-3 py-2.5 font-medium">Candidate</th>
                <th className="px-3 py-2.5 font-medium">Score</th>
                <th className="px-3 py-2.5 font-medium">Matched skills</th>
                <th className="px-3 py-2.5 font-medium">Missing skills</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Shortlist</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((result) => (
                <tr
                  key={result.id}
                  className="border-t border-border align-top hover:bg-secondary/30"
                >
                  <td className="px-3 py-3">
                    <Checkbox
                      aria-label={`Select ${result.resume.name || "candidate"}`}
                      checked={selected.has(result.id)}
                      onChange={() =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(result.id)) next.delete(result.id);
                          else next.add(result.id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-3 font-semibold tabular-nums">#{result.rank}</td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      className="text-left font-semibold hover:text-primary hover:underline"
                      onClick={() => setDetail(result)}
                    >
                      {result.resume.name || "Name not detected"}
                    </button>
                    <p className="text-xs text-muted-foreground">
                      {result.resume.email || "No email found"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        result.resume.qualification,
                        result.resume.experience_months
                          ? `${result.resume.experience_years} yrs`
                          : "",
                        result.resume.location,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => setDetail(result)}
                      aria-label={`See how the score for ${result.resume.name} was calculated`}
                    >
                      <ScoreMeter score={result.score} />
                    </button>
                  </td>
                  <td className="max-w-[220px] px-3 py-3">
                    <SkillChips skills={result.matched_skills} variant="success" limit={4} />
                  </td>
                  <td className="max-w-[220px] px-3 py-3">
                    <SkillChips skills={result.missing_skills} variant="warning" limit={4} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={result.resume.status} label={result.resume.status_label} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Button
                      size="sm"
                      variant={result.shortlisted ? "default" : "outline"}
                      disabled={busy}
                      onClick={() => void setShortlist([result.id], !result.shortlisted)}
                      aria-pressed={result.shortlisted}
                    >
                      {result.shortlisted ? <Star className="fill-current" /> : <Star />}
                      {result.shortlisted ? "Shortlisted" : "Shortlist"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent>
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>
                  #{detail.rank} {detail.resume.name || "Candidate"}
                </DialogTitle>
                <DialogDescription>
                  Match score {detail.score.toFixed(1)}% for {run.job_title || "this job"}. Parts
                  the job does not specify are left out and the remaining weights are rebalanced.
                </DialogDescription>
              </DialogHeader>
              <ScoreBreakdown components={detail.breakdown} />
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    Matched skills
                  </p>
                  <SkillChips skills={detail.matched_skills} variant="success" limit={30} />
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    Missing skills
                  </p>
                  <SkillChips skills={detail.missing_skills} variant="warning" limit={30} />
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <EmailDialog
        open={emailOpen}
        onOpenChange={setEmailOpen}
        results={results}
        selected={selectedResults}
        onSent={() =>
          recruitingApi
            .getRun(run.id)
            .then(onChange)
            .catch(() => undefined)
        }
      />
    </section>
  );
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (event.target.value === "") onChange(min);
          else if (Number.isFinite(next)) onChange(Math.max(min, Math.min(max, next)));
        }}
      />
    </div>
  );
}

type Audience = "selected" | "shortlisted" | "others";

function EmailDialog({
  open,
  onOpenChange,
  results,
  selected,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  results: ScreeningResult[];
  selected: ScreeningResult[];
  onSent: () => void;
}) {
  const [kind, setKind] = useState<"shortlisted" | "rejected">("shortlisted");
  const [audience, setAudience] = useState<Audience>("shortlisted");
  const [templates, setTemplates] = useState<Record<string, EmailTemplate> | null>(null);
  const [delivery, setDelivery] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<EmailResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    setAudience(selected.length ? "selected" : "shortlisted");
    recruitingApi
      .emailTemplates()
      .then((data) => {
        setTemplates(data.templates);
        setDelivery(data.delivery);
        setLoadError(null);
      })
      .catch((err) => setLoadError(getApiErrorMessage(err, "Could not load email templates.")));
  }, [open, selected.length]);

  useEffect(() => {
    if (!templates) return;
    setSubject(templates[kind].subject);
    setBody(templates[kind].body);
  }, [kind, templates]);

  const recipients =
    audience === "selected"
      ? selected
      : audience === "shortlisted"
        ? results.filter((r) => r.shortlisted)
        : results.filter((r) => !r.shortlisted);
  const withEmail = recipients.filter((r) => r.resume.email);

  const send = async () => {
    setSending(true);
    try {
      const response = await recruitingApi.sendEmails({
        kind,
        resume_ids: recipients.map((r) => r.resume.id),
        subject,
        body,
      });
      setResult(response);
      const mode = response.delivery === "console" ? " (printed to the server console)" : "";
      toast.success(`Sent ${response.sent.length} email(s)${mode}`);
      onSent();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not send emails."));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle>Email candidates</DialogTitle>
          <DialogDescription>
            Send a personalised update. <code>{"{name}"}</code> is replaced with each candidate's
            name. Candidate status changes to Shortlisted or Not selected after a successful send.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex-1 space-y-4 overflow-y-auto px-1">
          {loadError && (
            <p role="alert" className="text-sm text-destructive">
              {loadError}
            </p>
          )}
          {delivery === "" && templates && (
            <p
              role="alert"
              className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-200"
            >
              Email is not configured on this server, so sending will fail. Set EMAIL_HOST,
              EMAIL_HOST_USER and EMAIL_HOST_PASSWORD (or EMAIL_BACKEND=console for local testing)
              in <code>.env</code>.
            </p>
          )}
          {delivery === "console" && (
            <p className="rounded-md border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">
              Development mode: messages are printed to the backend terminal instead of being
              delivered.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <FilterSelect
              id="email-kind"
              label="Message"
              value={kind}
              allLabel="Shortlisted"
              options={[
                { value: "shortlisted", label: "Shortlisted - invite to next round" },
                { value: "rejected", label: "Not selected - polite update" },
              ]}
              onChange={(value) => setKind((value || "shortlisted") as typeof kind)}
            />
            <FilterSelect
              id="email-audience"
              label="Recipients"
              value={audience}
              allLabel="Shortlisted candidates"
              options={[
                ...(selected.length
                  ? [{ value: "selected", label: `Selected candidates (${selected.length})` }]
                  : []),
                {
                  value: "shortlisted",
                  label: `Shortlisted candidates (${results.filter((r) => r.shortlisted).length})`,
                },
                {
                  value: "others",
                  label: `Everyone not shortlisted (${results.filter((r) => !r.shortlisted).length})`,
                },
              ]}
              onChange={(value) => setAudience((value || "shortlisted") as Audience)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {withEmail.length} of {recipients.length} recipient(s) have an email address
            {recipients.length > 100 ? ". Only 100 can be emailed at once." : "."}
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="email-subject">Subject</Label>
            <Input
              id="email-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={200}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email-body">Message</Label>
            <Textarea
              id="email-body"
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="resize-y"
            />
          </div>
          {result && (
            <div className="rounded-md border border-border p-3 text-sm">
              <p className="font-semibold">
                Sent {result.sent.length} · failed {result.failed.length} · skipped{" "}
                {result.skipped.length}
              </p>
              {[
                ...result.failed.map((f) => `${f.email}: ${f.error}`),
                ...result.skipped.map((s) => `${s.name || "Candidate"}: ${s.reason}`),
              ].map((line) => (
                <p key={line} className="mt-1 text-xs text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            onClick={() => void send()}
            disabled={
              sending ||
              !withEmail.length ||
              recipients.length > 100 ||
              !subject.trim() ||
              !body.trim()
            }
          >
            {sending ? <Loader2 className="animate-spin" /> : <Mail />}
            {sending ? "Sending..." : `Send to ${withEmail.length}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
