import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  FolderInput,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  Users,
  WandSparkles,
} from "lucide-react";
import { toast } from "sonner";
import { RecruiterConversation } from "@/components/portal/Conversation";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import {
  EmptyState,
  FileDropzone,
  FilterSelect,
  SkillChips,
  StatusBadge,
} from "@/components/recruiting/widgets";
import {
  SCREEN_SELECTION_KEY,
  SOURCES,
  formatBytes,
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
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { openBlob, saveBlob } from "@/lib/download";
import { getApiErrorMessage } from "@/lib/resumeApi";
import {
  STATUS_OPTIONS,
  readBlobError,
  recruitingApi,
  type AnalyticsData,
  type CandidateResume,
  type CandidateResumeDetail,
  type CandidateStatus,
  type IntegrationStatus,
  type Paginated,
  type PoolQuery,
  type UploadSummary,
} from "@/lib/recruitingApi";

export const Route = createFileRoute("/talent-pool")({
  component: () => (
    <RoleGate require="recruiter">
      <TalentPoolPage />
    </RoleGate>
  ),
});

const ACCEPT = ".pdf,.docx,.txt,.zip,.csv";
const PAGE_SIZE = 20;

function TalentPoolPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState<PoolQuery>({ page: 1, ordering: "newest" });
  const [searchText, setSearchText] = useState("");
  const [data, setData] = useState<Paginated<CandidateResume> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [facets, setFacets] = useState<AnalyticsData["filters"] | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<CandidateResume | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    recruitingApi
      .listResumes({ ...query, page_size: PAGE_SIZE })
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch(
        (err) => active && setError(getApiErrorMessage(err, "Could not load the talent pool.")),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [query, refreshKey]);

  useEffect(() => {
    recruitingApi
      .analytics({})
      .then((result) => setFacets(result.filters))
      .catch(() => setFacets(null));
    recruitingApi
      .status()
      .then(setIntegrations)
      .catch(() => setIntegrations(null));
  }, [refreshKey]);

  // Debounce the search box.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery((current) =>
        current.search === searchText.trim()
          ? current
          : { ...current, search: searchText.trim(), page: 1 },
      );
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const updateFilter = (key: keyof PoolQuery, value: string) => {
    setQuery((current) => ({ ...current, [key]: value, page: 1 }));
    setSelected(new Set());
  };

  const rows = useMemo(() => data?.results ?? [], [data]);
  const totalPages = data ? Math.max(1, Math.ceil(data.count / PAGE_SIZE)) : 1;
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  const toggleAll = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) rows.forEach((row) => next.delete(row.id));
      else rows.forEach((row) => next.add(row.id));
      return next;
    });
  };

  const toggleOne = (id: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const exportExcel = async (ids?: number[]) => {
    try {
      const { blob, filename } = await recruitingApi.exportPool(
        ids?.length ? { ids: ids.join(",") } : { ...query, page: undefined },
      );
      saveBlob(blob, filename);
      toast.success("Excel file downloaded");
    } catch (err) {
      toast.error(getApiErrorMessage(await readBlobError(err), "Could not export candidates."));
    }
  };

  const screenSelected = () => {
    try {
      window.sessionStorage.setItem(SCREEN_SELECTION_KEY, JSON.stringify([...selected]));
    } catch {
      /* storage unavailable: the screening page falls back to the whole pool */
    }
    void navigate({ to: "/screening" });
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await recruitingApi.deleteResume(toDelete.id);
      toast.success(`Deleted ${toDelete.name || toDelete.original_filename}`);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(toDelete.id);
        return next;
      });
      setToDelete(null);
      if (detailId === toDelete.id) setDetailId(null);
      refresh();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not delete the resume."));
    }
  };

  return (
    <PageShell
      eyebrow="Recruiting"
      title="Talent pool"
      description="Upload resumes in bulk, review the details extracted by the parser, and manage every candidate in one place."
      actions={
        <>
          <Button variant="outline" onClick={() => void exportExcel()} disabled={!data?.count}>
            <Download />
            Export Excel
          </Button>
          <Button onClick={() => void navigate({ to: "/screening" })}>
            <WandSparkles />
            Screen against a job
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <UploadPanel integrations={integrations} onUploaded={refresh} />
        <DrivePanel integrations={integrations} onImported={refresh} />
      </div>

      <section className="toon p-4 sm:p-6" aria-labelledby="pool-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="pool-heading" className="font-display text-lg font-bold sm:text-xl">
              Candidates
            </h2>
            <p className="text-sm text-muted-foreground">
              {data ? `${data.count} resume${data.count === 1 ? "" : "s"} match the filters.` : " "}
            </p>
          </div>
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{selected.size} selected</Badge>
              <Button size="sm" variant="outline" onClick={() => void exportExcel([...selected])}>
                <Download />
                Export selected
              </Button>
              <Button size="sm" onClick={screenSelected}>
                <WandSparkles />
                Screen selected
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
          <div className="space-y-1.5">
            <label htmlFor="pool-search" className="text-xs font-medium text-muted-foreground">
              Search
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="pool-search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Name, email, phone, city or file"
                className="pl-9"
              />
            </div>
          </div>
          <FilterSelect
            id="pool-status"
            label="Status"
            value={query.status ?? ""}
            options={STATUS_OPTIONS}
            onChange={(value) => updateFilter("status", value)}
          />
          <FilterSelect
            id="pool-qualification"
            label="Qualification"
            value={query.qualification ?? ""}
            options={(facets?.qualifications ?? []).map((q) => ({ value: q, label: q }))}
            onChange={(value) => updateFilter("qualification", value)}
          />
          <FilterSelect
            id="pool-skill"
            label="Skill"
            value={query.skill ?? ""}
            options={(facets?.skills ?? []).map((s) => ({ value: s, label: s }))}
            onChange={(value) => updateFilter("skill", value)}
          />
          <FilterSelect
            id="pool-source"
            label="Source"
            value={query.source ?? ""}
            options={(facets?.sources ?? []).map((s) => ({ value: s, label: s }))}
            onChange={(value) => updateFilter("source", value)}
          />
        </div>

        <div className="mt-5">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : loading && !data ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={
                data?.count === 0 && !query.search && !query.status
                  ? "No resumes yet"
                  : "No matches"
              }
              message={
                data?.count === 0 && !query.search && !query.status
                  ? "Upload PDF, DOCX, TXT, ZIP or CSV files above. Candidates who upload through Job Match also appear here."
                  : "Try a different search or clear the filters."
              }
            />
          ) : (
            <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
              <ul className="space-y-3 md:hidden">
                {rows.map((row) => (
                  <li key={row.id} className="rounded-lg border border-border p-4">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        aria-label={`Select ${row.name || row.original_filename}`}
                        checked={selected.has(row.id)}
                        onChange={() => toggleOne(row.id)}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setDetailId(row.id)}
                          className="text-left font-semibold hover:text-primary hover:underline"
                        >
                          {row.name || "Name not detected"}
                        </button>
                        <p className="truncate text-xs text-muted-foreground">
                          {row.email || "No email found"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[
                            row.qualification,
                            row.experience_months ? `${row.experience_years} yrs` : "",
                            row.location,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <StatusBadge status={row.status} label={row.status_label} />
                    </div>
                    <div className="mt-3">
                      <SkillChips skills={row.skills} limit={5} />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {row.source} · {formatDate(row.created_at)}
                      </span>
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => setDetailId(row.id)}>
                          View
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${row.name || row.original_filename}`}
                          onClick={() => setToDelete(row)}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
                <table className="w-full min-w-[880px] text-sm">
                  <thead className="bg-secondary/60 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="w-10 px-3 py-2.5">
                        <Checkbox
                          aria-label="Select all candidates on this page"
                          checked={allSelected}
                          indeterminate={!allSelected && rows.some((row) => selected.has(row.id))}
                          onChange={toggleAll}
                        />
                      </th>
                      <th className="px-3 py-2.5 font-medium">Candidate</th>
                      <th className="px-3 py-2.5 font-medium">Qualification</th>
                      <th className="px-3 py-2.5 font-medium">Experience</th>
                      <th className="px-3 py-2.5 font-medium">Top skills</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Added</th>
                      <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className="border-t border-border align-top hover:bg-secondary/30"
                      >
                        <td className="px-3 py-3">
                          <Checkbox
                            aria-label={`Select ${row.name || row.original_filename}`}
                            checked={selected.has(row.id)}
                            onChange={() => toggleOne(row.id)}
                          />
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => setDetailId(row.id)}
                            className="text-left font-semibold text-foreground hover:text-primary hover:underline"
                          >
                            {row.name || "Name not detected"}
                          </button>
                          <p className="text-xs text-muted-foreground">
                            {row.email || "No email found"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[row.phone, row.location].filter(Boolean).join(" · ")}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          {row.qualification || <span className="text-muted-foreground">-</span>}
                          {row.predicted_category && (
                            <p
                              className="mt-1 text-xs text-muted-foreground"
                              title="Predicted by the resume classifier"
                            >
                              {row.predicted_category.replace(/-/g, " ").toLowerCase()}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {row.experience_months ? `${row.experience_years} yrs` : "-"}
                        </td>
                        <td className="max-w-[260px] px-3 py-3">
                          <SkillChips skills={row.skills} limit={4} />
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge status={row.status} label={row.status_label} />
                          <p className="mt-1 text-xs text-muted-foreground">{row.source}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                          {formatDate(row.created_at)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setDetailId(row.id)}>
                              View
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Delete ${row.name || row.original_filename}`}
                              onClick={() => setToDelete(row)}
                            >
                              <Trash2 className="text-destructive" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                <FilterSelect
                  id="pool-ordering"
                  label="Sort by"
                  value={query.ordering === "newest" ? "" : (query.ordering ?? "")}
                  allLabel="Newest first"
                  options={[
                    { value: "oldest", label: "Oldest first" },
                    { value: "name", label: "Name (A-Z)" },
                    { value: "experience", label: "Most experience" },
                  ]}
                  onChange={(value) => updateFilter("ordering", value || "newest")}
                />
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={(query.page ?? 1) <= 1}
                    onClick={() => setQuery((q) => ({ ...q, page: (q.page ?? 1) - 1 }))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft />
                  </Button>
                  <span className="text-muted-foreground">
                    Page {query.page ?? 1} of {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={(query.page ?? 1) >= totalPages}
                    onClick={() => setQuery((q) => ({ ...q, page: (q.page ?? 1) + 1 }))}
                    aria-label="Next page"
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <CandidateDetailDialog
        id={detailId}
        onClose={() => setDetailId(null)}
        onChanged={refresh}
        onDelete={(row) => setToDelete(row)}
      />

      <Dialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this resume?</DialogTitle>
            <DialogDescription>
              {toDelete?.name || toDelete?.original_filename} will be removed from the talent pool,
              together with the stored file and its screening results. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              <Trash2 />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}

function UploadPanel({
  integrations,
  onUploaded,
}: {
  integrations: IntegrationStatus | null;
  onUploaded: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [source, setSource] = useState("CEIPAL");
  const [progress, setProgress] = useState<number | null>(null);
  const [summary, setSummary] = useState<UploadSummary | null>(null);
  const maxMb = integrations?.max_upload_mb ?? 5;
  const maxFiles = integrations?.max_files_per_upload ?? 50;

  const addFiles = (incoming: File[]) => {
    const allowed = incoming.filter((file) => /\.(pdf|docx|txt|zip|csv)$/i.test(file.name));
    const rejected = incoming.length - allowed.length;
    if (rejected)
      toast.error(`${rejected} file(s) skipped: only PDF, DOCX, TXT, ZIP and CSV are supported.`);
    const tooLarge = allowed.filter(
      (file) => !/\.(zip|csv)$/i.test(file.name) && file.size > maxMb * 1024 * 1024,
    );
    if (tooLarge.length)
      toast.error(`${tooLarge.length} file(s) are larger than ${maxMb} MB and were skipped.`);
    const accepted = allowed.filter((file) => !tooLarge.includes(file));
    setFiles((current) => {
      const merged = [...current];
      for (const file of accepted) {
        if (!merged.some((f) => f.name === file.name && f.size === file.size)) merged.push(file);
      }
      if (merged.length > maxFiles) {
        toast.error(`Upload at most ${maxFiles} files at a time (use a ZIP for more).`);
        return merged.slice(0, maxFiles);
      }
      return merged;
    });
    setSummary(null);
  };

  const upload = async () => {
    if (!files.length) return;
    setProgress(0);
    try {
      const result = await recruitingApi.uploadResumes(files, source, setProgress);
      setSummary(result);
      setFiles([]);
      const { created, updated, duplicate, error } = result.counts;
      toast.success(
        `Parsed ${created + updated} resume(s)` +
          (duplicate ? `, ${duplicate} duplicate(s) skipped` : "") +
          (error ? `, ${error} could not be read` : ""),
      );
      onUploaded();
    } catch (err) {
      const data = (err as { response?: { data?: UploadSummary } }).response?.data;
      if (data?.items) {
        setSummary(data);
        toast.error("None of the files could be parsed. See the details below.");
      } else {
        toast.error(getApiErrorMessage(err, "Upload failed."));
      }
    } finally {
      setProgress(null);
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="upload-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="upload-heading" className="font-display text-lg font-bold">
          Upload resumes
        </h2>
        <span className="text-[0.65rem] font-semibold uppercase tracking-widest text-primary">
          Single or bulk
        </span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Each file is parsed for contact details, skills, education, experience and projects. A
        resume with an email already in the pool updates that candidate.
      </p>
      <div className="mt-4">
        <FileDropzone
          accept={ACCEPT}
          multiple
          disabled={progress !== null}
          hint={`PDF, DOCX or TXT up to ${maxMb} MB each · ZIP archives · CSV datasets with a resume text column · up to ${maxFiles} files`}
          onFiles={addFiles}
        />
      </div>
      {files.length > 0 && (
        <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-sm">
          {files.map((file) => (
            <li
              key={`${file.name}-${file.size}`}
              className="flex items-center justify-between gap-3 rounded-md bg-secondary/40 px-3 py-1.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{file.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                {formatBytes(file.size)}
                <button
                  type="button"
                  className="rounded p-0.5 hover:text-destructive"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles((current) => current.filter((f) => f !== file))}
                  disabled={progress !== null}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="w-48">
          <FilterSelect
            id="upload-source"
            label="Source"
            value={source}
            allLabel="Upload"
            options={SOURCES.map((s) => ({ value: s, label: s }))}
            onChange={(value) => setSource(value || "Upload")}
          />
        </div>
        <Button onClick={() => void upload()} disabled={!files.length || progress !== null}>
          {progress !== null ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {progress !== null
            ? progress < 100
              ? `Uploading ${progress}%`
              : "Parsing resumes..."
            : `Parse ${files.length || ""} file${files.length === 1 ? "" : "s"}`}
        </Button>
      </div>
      {progress !== null && <Progress value={progress} className="mt-3 h-1.5" />}
      {summary && <UploadResults summary={summary} />}
    </section>
  );
}

function UploadResults({ summary }: { summary: UploadSummary }) {
  const labels = {
    created: { text: "Added", variant: "success" as const },
    updated: { text: "Updated", variant: "default" as const },
    duplicate: { text: "Duplicate", variant: "secondary" as const },
    error: { text: "Failed", variant: "destructive" as const },
  };
  return (
    <div className="mt-4 rounded-lg border border-border">
      <div className="flex flex-wrap gap-2 border-b border-border px-3 py-2 text-xs">
        {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
          <Badge key={key} variant={labels[key].variant}>
            {labels[key].text}: {summary.counts[key]}
          </Badge>
        ))}
      </div>
      <ul className="max-h-48 divide-y divide-border overflow-y-auto text-sm">
        {summary.items.map((item, index) => (
          <li
            key={`${item.filename}-${index}`}
            className="flex items-start justify-between gap-3 px-3 py-2"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{item.filename}</span>
              {item.error ? (
                <span className="text-xs text-destructive">{item.error}</span>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {item.name || "Name not detected"}
                </span>
              )}
            </span>
            <Badge variant={labels[item.status].variant}>{labels[item.status].text}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DrivePanel({
  integrations,
  onImported,
}: {
  integrations: IntegrationStatus | null;
  onImported: () => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<UploadSummary | null>(null);
  const disabled = integrations !== null && !integrations.google_drive_import;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    try {
      const result = await recruitingApi.importDrive(url.trim(), "Google Drive");
      setSummary(result);
      toast.success(
        `Imported ${result.counts.created + result.counts.updated} resume(s) from Google Drive`,
      );
      setUrl("");
      onImported();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Google Drive import failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="toon p-4 sm:p-6" aria-labelledby="drive-heading">
      <div className="flex items-center gap-3">
        <span className="toon-icon">
          <FolderInput className="h-5 w-5" />
        </span>
        <div>
          <h2 id="drive-heading" className="font-display text-lg font-bold">
            Import from Google Drive
          </h2>
          <p className="text-xs text-muted-foreground">
            Public file or folder link (up to 50 files)
          </p>
        </div>
      </div>
      <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="drive-url">Share link</Label>
          <Input
            id="drive-url"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            disabled={busy || disabled}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Set sharing to <strong>Anyone with the link</strong>. Files are downloaded by the server,
          parsed, and added with the source "Google Drive".
        </p>
        <Button type="submit" className="w-full" disabled={busy || disabled || !url.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <FolderInput />}
          {busy ? "Importing..." : "Import resumes"}
        </Button>
        {disabled && (
          <p className="text-xs text-muted-foreground">
            Google Drive import is disabled on this server.
          </p>
        )}
      </form>
      {summary && <UploadResults summary={summary} />}
    </section>
  );
}

function CandidateDetailDialog({
  id,
  onClose,
  onChanged,
  onDelete,
}: {
  id: number | null;
  onClose: () => void;
  onChanged: () => void;
  onDelete: (row: CandidateResume) => void;
}) {
  const [detail, setDetail] = useState<CandidateResumeDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"file" | "builder" | "status" | null>(null);

  useEffect(() => {
    if (id === null) return;
    let active = true;
    setLoading(true);
    setDetail(null);
    recruitingApi
      .getResume(id)
      .then((result) => active && setDetail(result))
      .catch((err) => {
        toast.error(getApiErrorMessage(err, "Could not load the candidate."));
        onClose();
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, onClose]);

  const viewFile = async () => {
    if (!detail) return;
    setBusy("file");
    try {
      const { blob } = await recruitingApi.resumeFile(detail.id);
      const isInline = blob.type.includes("pdf") || blob.type.startsWith("text/");
      if (isInline && openBlob(blob)) return;
      saveBlob(blob, detail.original_filename || "resume");
    } catch (err) {
      toast.error(getApiErrorMessage(await readBlobError(err), "Could not open the file."));
    } finally {
      setBusy(null);
    }
  };

  const openInBuilder = async () => {
    if (!detail) return;
    setBusy("builder");
    try {
      const { resume_id } = await recruitingApi.toBuilder(detail.id);
      toast.success("Resume imported into the Builder");
      window.location.assign(`/resume-builder?resume=${resume_id}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not import into the Builder."));
      setBusy(null);
    }
  };

  const changeStatus = async (status: CandidateStatus) => {
    if (!detail || status === detail.status) return;
    setBusy("status");
    try {
      setDetail(await recruitingApi.updateStatus(detail.id, status));
      toast.success("Status updated");
      onChanged();
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Could not update the status."));
    } finally {
      setBusy(null);
    }
  };

  const sections: Array<[string, string]> = detail
    ? [
        ["Summary", detail.summary],
        ["Experience", detail.experience],
        ["Education", detail.education],
        ["Projects", detail.projects],
        ["Internships", detail.internships],
        ["Certifications", detail.certifications],
        ["Achievements", detail.achievements],
      ].filter((entry): entry is [string, string] => Boolean(entry[1]))
    : [];

  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent wide>
        {loading || !detail ? (
          <div className="space-y-3">
            <DialogTitle className="sr-only">Loading candidate</DialogTitle>
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{detail.name || "Name not detected"}</DialogTitle>
              <DialogDescription>
                {[detail.email, detail.phone, detail.location].filter(Boolean).join(" · ") ||
                  "No contact details found"}
              </DialogDescription>
            </DialogHeader>
            <div className="-mx-1 flex-1 space-y-5 overflow-y-auto px-1">
              <div className="flex flex-wrap items-end gap-3">
                <StatusBadge status={detail.status} label={detail.status_label} />
                <div className="w-44">
                  <FilterSelect
                    id="detail-status"
                    label="Change status"
                    value={detail.status}
                    allLabel="Keep current"
                    options={STATUS_OPTIONS}
                    onChange={(value) => value && void changeStatus(value as CandidateStatus)}
                  />
                </div>
              </div>

              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <Fact label="Qualification" value={detail.qualification} />
                <Fact
                  label="Experience"
                  value={detail.experience_months ? `${detail.experience_years} years` : ""}
                />
                <Fact label="Visa status" value={detail.visa_status} />
                <Fact label="Source" value={detail.source} />
                <Fact
                  label="Predicted category"
                  value={
                    detail.predicted_category
                      ? `${detail.predicted_category} (${Math.round((detail.predicted_confidence ?? 0) * 100)}%)`
                      : ""
                  }
                />
                <Fact
                  label="File"
                  value={`${detail.original_filename}${detail.file_size ? ` · ${formatBytes(detail.file_size)}` : ""}`}
                />
              </dl>

              {(detail.linkedin || detail.github || detail.portfolio) && (
                <div className="flex flex-wrap gap-3 text-sm">
                  {[
                    ["LinkedIn", detail.linkedin],
                    ["GitHub", detail.github],
                    ["Portfolio", detail.portfolio],
                  ]
                    .filter(([, href]) => href)
                    .map(([label, href]) => (
                      <a
                        key={label}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        {label}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ))}
                </div>
              )}

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Skills
                </h4>
                <SkillChips skills={detail.skills} limit={40} />
              </div>

              {detail.parse_warnings.length > 0 && (
                <ul className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">
                  {detail.parse_warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              {detail.screenings.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    Screening history
                  </h4>
                  <ul className="divide-y divide-border rounded-md border border-border text-sm">
                    {detail.screenings.map((screening) => (
                      <li
                        key={screening.run_id}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <span className="min-w-0 truncate">
                          {screening.job_title || "Untitled job"}{" "}
                          <span className="text-xs text-muted-foreground">
                            · rank {screening.rank} · {formatDate(screening.created_at)}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          {screening.shortlisted && <Badge variant="success">Shortlisted</Badge>}
                          <span className="font-semibold tabular-nums">
                            {screening.score.toFixed(1)}%
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-border p-4">
                <RecruiterConversation target={{ resume: detail.id }} />
              </div>

              {sections.map(([title, body]) => (
                <div key={title}>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {title}
                  </h4>
                  <p className="max-h-48 overflow-y-auto whitespace-pre-line rounded-md bg-secondary/30 p-3 text-sm leading-6">
                    {body}
                  </p>
                </div>
              ))}
            </div>
            <DialogFooter className="border-t border-border pt-4">
              <Button variant="ghost" className="text-destructive" onClick={() => onDelete(detail)}>
                <Trash2 />
                Delete
              </Button>
              <Button variant="outline" onClick={() => void viewFile()} disabled={busy !== null}>
                {busy === "file" ? <Loader2 className="animate-spin" /> : <FileText />}
                {detail.has_file ? "Original file" : "Extracted text"}
              </Button>
              <Button onClick={() => void openInBuilder()} disabled={busy !== null}>
                {busy === "builder" ? <Loader2 className="animate-spin" /> : <Sparkles />}
                Open in Builder
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-secondary/40 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-medium" title={value}>
        {value || "Not detected"}
      </dd>
    </div>
  );
}
