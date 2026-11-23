import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, ClipboardList, Download, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { ApplicationDialog } from "@/components/portal/ApplicationsBoard";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import {
  APPLICATION_STATUS,
  portalApi,
  type Application,
  type ApplicationStatus,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/pipeline")({
  validateSearch: (search: Record<string, unknown>): { job?: string } =>
    typeof search.job === "string" || typeof search.job === "number"
      ? { job: String(search.job) }
      : {},
  component: () => (
    <RoleGate require="recruiter">
      <Pipeline />
    </RoleGate>
  ),
});

// Every stage a recruiter can set (withdrawn is the candidate's own choice).
const COLUMNS: ApplicationStatus[] = APPLICATION_STATUS.map((s) => s.value).filter(
  (value) => value !== "withdrawn",
);
const LABEL = Object.fromEntries(APPLICATION_STATUS.map((s) => [s.value, s.label])) as Record<
  ApplicationStatus,
  string
>;

function Pipeline() {
  const { job } = Route.useSearch();
  const navigate = useNavigate();
  const jobs = useLoad(() => portalApi.jobs({ scope: "mine", page_size: 100 }), []);
  const selected = job ?? (jobs.data?.results[0] ? String(jobs.data.results[0].id) : "");
  const board = useLoad(
    () =>
      selected ? portalApi.applications({ job: selected, page_size: 100 }) : Promise.resolve(null),
    [selected],
  );
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<ApplicationStatus | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  const apps = board.data?.results ?? [];
  const withdrawn = apps.filter((a) => a.status === "withdrawn").length;

  const move = async (app: Application, status: ApplicationStatus) => {
    if (app.status === status) return;
    if (app.status === "withdrawn") {
      toast.error("The candidate withdrew this application.");
      return;
    }
    const previous = board.data;
    // Optimistic: move the card now, put it back if the server refuses.
    if (previous) {
      board.setData({
        ...previous,
        results: previous.results.map((a) =>
          a.id === app.id ? { ...a, status, status_label: LABEL[status] } : a,
        ),
      });
    }
    try {
      await portalApi.updateApplication(app.id, { status });
      toast.success(`${app.candidate.name} moved to ${LABEL[status]}. They were notified.`);
    } catch (problem) {
      if (previous) board.setData(previous);
      toast.error(getApiErrorMessage(problem, "Could not move the candidate."));
    }
  };

  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="Pipeline"
      description="Every applicant for one job, by stage. Drag a card to another column, or use its Move to menu."
      actions={
        selected && (
          <Button
            variant="outline"
            onClick={() => void portalApi.exportApplications({ job: selected })}
          >
            <Download /> Export to Excel
          </Button>
        )
      }
    >
      <div className="max-w-sm">
        <FilterSelect
          id="pipeline-job"
          label="Job"
          value={selected}
          allLabel="Choose a job"
          options={(jobs.data?.results ?? []).map((j) => ({
            value: String(j.id),
            label: `${j.title} (${j.status_label})`,
          }))}
          onChange={(value) =>
            void navigate({ to: "/pipeline", search: value ? { job: value } : {} })
          }
        />
      </div>

      {jobs.error && <ErrorNote message={jobs.error} onRetry={() => void jobs.reload()} />}
      {board.error && <ErrorNote message={board.error} onRetry={() => void board.reload()} />}
      {jobs.data && jobs.data.results.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title="No job posts yet"
          message="Post a job to start building a pipeline."
          action={
            <Button asChild>
              <Link to="/post-job" search={{ id: undefined }}>
                Post a job
              </Link>
            </Button>
          }
        />
      ) : board.loading && !board.data ? (
        <LoadingRows rows={3} />
      ) : (
        <>
          {withdrawn > 0 && (
            <p className="text-sm text-muted-foreground">
              {withdrawn} {withdrawn === 1 ? "candidate" : "candidates"} withdrew and are not shown.
            </p>
          )}
          <div className="flex gap-3 overflow-x-auto pb-4" aria-label="Pipeline board">
            {COLUMNS.map((column) => {
              const cards = apps.filter((a) => a.status === column);
              return (
                <section
                  key={column}
                  aria-label={`${LABEL[column]}, ${cards.length} candidates`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(column);
                  }}
                  onDragLeave={() => setOver((current) => (current === column ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault();
                    setOver(null);
                    const app = apps.find((a) => a.id === dragging);
                    if (app) void move(app, column);
                  }}
                  className={cn(
                    "flex w-64 shrink-0 flex-col rounded-xl border border-border bg-secondary/40 p-2 transition-colors",
                    over === column && "border-primary bg-primary/5",
                  )}
                >
                  <h2 className="flex items-center justify-between px-2 py-1.5 text-sm font-semibold">
                    {LABEL[column]}
                    <Badge variant="secondary">{cards.length}</Badge>
                  </h2>
                  <ul className="min-h-24 space-y-2">
                    {cards.map((app) => (
                      <li
                        key={app.id}
                        draggable
                        onDragStart={() => setDragging(app.id)}
                        onDragEnd={() => setDragging(null)}
                        className={cn(
                          "rounded-lg border border-border bg-card p-3 text-sm shadow-sm",
                          dragging === app.id && "opacity-50",
                        )}
                      >
                        <div className="flex items-start gap-2">
                          <GripVertical
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-grab text-muted-foreground"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => setOpenId(app.id)}
                              className="block w-full truncate text-left font-semibold hover:text-primary"
                            >
                              {app.candidate.name}
                            </button>
                            <p className="truncate text-xs text-muted-foreground">
                              {app.candidate.headline ||
                                app.candidate.location ||
                                app.candidate.username}
                            </p>
                            <p className="mt-1 flex items-center gap-1 text-xs">
                              {app.match_score !== null && (
                                <span className="font-medium">
                                  Match {Math.round(app.match_score)}
                                </span>
                              )}
                              {app.eligible && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3" /> eligible
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <label className="mt-2 block text-xs text-muted-foreground">
                          <span className="sr-only">Move {app.candidate.name} to</span>
                          <select
                            aria-label={`Move ${app.candidate.name} to`}
                            value={app.status}
                            onChange={(e) => void move(app, e.target.value as ApplicationStatus)}
                            className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                          >
                            {COLUMNS.map((status) => (
                              <option key={status} value={status}>
                                {status === app.status
                                  ? `In ${LABEL[status]}`
                                  : `Move to ${LABEL[status]}`}
                              </option>
                            ))}
                          </select>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
      {openId !== null && (
        <ApplicationDialog
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => void board.reload()}
        />
      )}
    </PageShell>
  );
}
