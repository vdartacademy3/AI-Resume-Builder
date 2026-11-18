import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  Briefcase,
  Columns3,
  Eye,
  EyeOff,
  FolderArchive,
  Pencil,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { portalApi, type JobPost } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";
import { ConfirmDialog, ErrorNote, LoadingRows, Pager } from "./ui";
import { relativeTime, useLoad } from "./hooks";

const STATUS_VARIANT = { open: "success", draft: "secondary", closed: "outline" } as const;

/** Job posts with status changes, editing and deletion. ``scope`` "all" adds moderation. */
export function JobsTable({
  scope,
  initialStatus = "",
  highlight,
}: {
  scope: "mine" | "all";
  initialStatus?: string;
  highlight?: string;
}) {
  const admin = scope === "all";
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [flag, setFlag] = useState("");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<JobPost | null>(null);
  const { data, error, loading, reload } = useLoad(
    () =>
      portalApi.jobs({
        scope,
        status,
        search: query,
        page,
        hidden: flag === "hidden" ? 1 : undefined,
        reported: flag === "reported" ? 1 : undefined,
      }),
    [scope, status, query, page, flag],
  );

  const update = async (
    job: JobPost,
    changes: Parameters<typeof portalApi.updateJob>[1],
    message: string,
  ) => {
    try {
      await portalApi.updateJob(job.id, changes);
      toast.success(message);
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the job."));
    }
  };

  return (
    <div className="space-y-4">
      <form
        className="toon grid gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setQuery(search);
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="jobs-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="jobs-search"
              className="pl-9"
              placeholder="Title, company or skill, then press Enter"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="jobs-status"
          label="Status"
          value={status}
          options={[
            { value: "open", label: "Open" },
            { value: "draft", label: "Draft" },
            { value: "closed", label: "Closed" },
          ]}
          onChange={(value) => {
            setPage(1);
            setStatus(value);
          }}
        />
        {admin && (
          <FilterSelect
            id="jobs-flag"
            label="Moderation"
            value={flag}
            options={[
              { value: "reported", label: "With open reports" },
              { value: "hidden", label: "Hidden from candidates" },
            ]}
            onChange={(value) => {
              setPage(1);
              setFlag(value);
            }}
          />
        )}
      </form>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" />}
          title={query || status || flag ? "No posts match" : "No job posts yet"}
          message={
            admin
              ? "Job posts from every recruiter appear here."
              : "Publish your first recruitment post to start receiving applications."
          }
          action={
            !admin && (
              <Button asChild>
                <Link to="/post-job" search={{ id: undefined }}>
                  Post a job
                </Link>
              </Button>
            )
          }
        />
      ) : (
        data && (
          <>
            <ul className="space-y-3">
              {data.results.map((job) => (
                <li
                  key={job.id}
                  className={cn(
                    "toon flex flex-col gap-4 p-4 lg:flex-row lg:items-center",
                    highlight === String(job.id) && "ring-2 ring-primary",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{job.title}</h3>
                      <Badge variant={STATUS_VARIANT[job.status]}>{job.status_label}</Badge>
                      {job.hidden_by_admin && (
                        <Badge variant="destructive">
                          <EyeOff className="h-3 w-3" /> Hidden
                        </Badge>
                      )}
                      {Boolean(job.open_report_count) && (
                        <Badge variant="warning">
                          <ShieldAlert className="h-3 w-3" /> {job.open_report_count} report
                          {job.open_report_count === 1 ? "" : "s"}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {job.company} · {job.location || "Location flexible"} · posted{" "}
                      {relativeTime(job.created_at)}
                      {admin && ` by ${job.recruiter_name}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to={admin ? "/admin-applications" : "/applications"}
                        search={{ job: String(job.id) }}
                      >
                        <Users /> {job.application_count ?? 0} applicants
                      </Link>
                    </Button>
                    {!admin && (
                      <Button asChild size="sm" variant="outline">
                        <Link to="/pipeline" search={{ job: String(job.id) }}>
                          <Columns3 /> Pipeline
                        </Link>
                      </Button>
                    )}
                    <Button asChild size="sm" variant="outline">
                      <Link to="/post-job" search={{ id: String(job.id) }}>
                        <Pencil /> Edit
                      </Link>
                    </Button>
                    {job.status === "open" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void update(
                            job,
                            { status: "closed" },
                            "Post closed. Candidates no longer see it.",
                          )
                        }
                      >
                        <FolderArchive /> Close
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void update(job, { status: "open" }, "Post published.")}
                      >
                        <Send /> {job.status === "draft" ? "Publish" : "Reopen"}
                      </Button>
                    )}
                    {admin && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void update(
                            job,
                            { hidden_by_admin: !job.hidden_by_admin },
                            job.hidden_by_admin
                              ? "Post visible to candidates again"
                              : "Post hidden from candidates",
                          )
                        }
                      >
                        {job.hidden_by_admin ? <Eye /> : <EyeOff />}
                        {job.hidden_by_admin ? "Unhide" : "Hide"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${job.title}`}
                      onClick={() => setDeleting(job)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this job post?"
        description={`"${deleting?.title}" and all ${deleting?.application_count ?? 0} applications to it are removed permanently. Applicants are notified. Close the post instead if you want to keep the records.`}
        confirmLabel="Delete permanently"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await portalApi.deleteJob(deleting.id);
            toast.success("Job deleted");
            void reload();
          } catch (problem) {
            toast.error(getApiErrorMessage(problem, "Could not delete."));
          }
        }}
      />
    </div>
  );
}
