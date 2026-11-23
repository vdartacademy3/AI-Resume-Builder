import { useState } from "react";
import {
  Ban,
  Download,
  CheckCircle2,
  MoreHorizontal,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { useAuth } from "@/lib/auth";
import { portalApi, type AdminUser } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { ActiveBadge, ConfirmDialog, ErrorNote, LoadingRows, Pager } from "./ui";
import { relativeTime, useLoad } from "./hooks";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AdminUsers({
  kind: role,
  initialStatus = "",
}: {
  kind: "candidate" | "recruiter";
  initialStatus?: string;
}) {
  const { username: me } = useAuth();
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.adminUsers({ role, status, search: query, page }),
    [role, status, query, page],
  );

  const change = async (
    user: AdminUser,
    payload: Parameters<typeof portalApi.updateUser>[1],
    message: string,
  ) => {
    try {
      await portalApi.updateUser(user.id, payload);
      toast.success(message);
      void reload();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the account."));
    }
  };

  const statusOptions = [
    { value: "active", label: "Active" },
    { value: "inactive", label: "Deactivated" },
    ...(role === "recruiter" ? [{ value: "pending", label: "Waiting for approval" }] : []),
  ];

  // The same controls are used by the desktop table and the phone cards.
  const actions = (user: AdminUser) => (
    <>
      {role === "recruiter" && !user.approved && (
        <Button
          size="sm"
          className="mr-2"
          onClick={() => void change(user, { approved: true }, `${user.username} approved`)}
        >
          <CheckCircle2 /> Approve
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Actions for ${user.username}`}
            disabled={user.username === me}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {user.is_active ? (
            <DropdownMenuItem
              onClick={() =>
                void change(
                  user,
                  { is_active: false },
                  `${user.username} deactivated and signed out`,
                )
              }
            >
              <UserX className="h-4 w-4" /> Deactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() => void change(user, { is_active: true }, `${user.username} activated`)}
            >
              <UserCheck className="h-4 w-4" /> Activate
            </DropdownMenuItem>
          )}
          {role === "recruiter" && user.approved && (
            <DropdownMenuItem
              onClick={() =>
                void change(
                  user,
                  { approved: false },
                  `Recruiter access withdrawn for ${user.username}`,
                )
              }
            >
              <Ban className="h-4 w-4" /> Withdraw approval
            </DropdownMenuItem>
          )}
          {role === "recruiter" && !user.approved && (
            <DropdownMenuItem
              onClick={() =>
                void change(
                  user,
                  { role: "candidate", approved: true },
                  `${user.username} rejected as recruiter (now a candidate)`,
                )
              }
            >
              <Ban className="h-4 w-4" /> Reject (make candidate)
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() =>
              void change(
                user,
                { role: role === "recruiter" ? "candidate" : "recruiter" },
                `${user.username} is now a ${role === "recruiter" ? "candidate" : "recruiter"}`,
              )
            }
          >
            <ShieldCheck className="h-4 w-4" /> Make{" "}
            {role === "recruiter" ? "candidate" : "recruiter"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onClick={() => setDeleting(user)}
          >
            <Trash2 className="h-4 w-4" /> Delete account
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <div className="space-y-4">
      <form
        className="toon grid gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setQuery(search);
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="users-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="users-search"
              className="pl-9"
              placeholder="Name, username or email, then press Enter"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="users-status"
          label="Account status"
          value={status}
          options={statusOptions}
          onChange={(value) => {
            setPage(1);
            setStatus(value);
          }}
        />
      </form>
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void portalApi
              .exportUsers({ role, status, search: query })
              .catch((problem) => toast.error(getApiErrorMessage(problem, "Export failed.")))
          }
        >
          <Download /> Export CSV
        </Button>
      </div>

      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={query || status ? "No accounts match" : `No ${role}s registered yet`}
          message={
            role === "recruiter"
              ? "Recruiters appear here when they sign up or are promoted."
              : "Candidates appear here when they sign up."
          }
        />
      ) : (
        data && (
          <>
            <ul className="space-y-3 md:hidden">
              {data.results.map((user) => (
                <li key={user.id} className="toon space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setDetailId(user.id)}
                        className="font-semibold hover:text-primary hover:underline"
                      >
                        {user.full_name}
                      </button>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.username} · {user.email || "no email"}
                        {user.organization ? ` · ${user.organization}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center">{actions(user)}</div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <ActiveBadge active={user.is_active} labels={["Active", "Deactivated"]} />
                    {role === "recruiter" && !user.approved && (
                      <Badge variant="warning">Pending approval</Badge>
                    )}
                  </div>
                  <dl className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">
                        {role === "recruiter" ? "Job posts" : "Applications"}
                      </dt>
                      <dd className="font-medium tabular-nums">
                        {role === "recruiter" ? user.job_count : user.application_count}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Joined</dt>
                      <dd className="font-medium">{relativeTime(user.date_joined)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Last sign-in</dt>
                      <dd className="font-medium">
                        {user.last_login ? relativeTime(user.last_login) : "Never"}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Account</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">
                      {role === "recruiter" ? "Job posts" : "Applications · resumes"}
                    </th>
                    <th className="px-4 py-3 font-medium">Joined</th>
                    <th className="px-4 py-3 font-medium">Last sign-in</th>
                    <th className="px-4 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((user) => (
                    <tr key={user.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailId(user.id)}
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {user.full_name}
                        </button>
                        <p className="text-xs text-muted-foreground">
                          {user.username} · {user.email || "no email"}
                          {user.organization ? ` · ${user.organization}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <ActiveBadge active={user.is_active} labels={["Active", "Deactivated"]} />
                          {role === "recruiter" && !user.approved && (
                            <Badge variant="warning">Pending approval</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {role === "recruiter"
                          ? user.job_count
                          : `${user.application_count} · ${user.resume_count}`}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {relativeTime(user.date_joined)}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {user.last_login ? relativeTime(user.last_login) : "Never"}
                      </td>
                      <td className="px-4 py-3 text-right">{actions(user)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}

      {detailId !== null && <UserDetails id={detailId} onClose={() => setDetailId(null)} />}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.username}?`}
        description={`This permanently removes the account and everything it owns: ${
          role === "recruiter"
            ? `${deleting?.job_count ?? 0} job posts and their applications`
            : `${deleting?.application_count ?? 0} applications and ${deleting?.resume_count ?? 0} resumes`
        }. Deactivate the account instead to keep the records.`}
        confirmLabel="Delete permanently"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await portalApi.deleteUser(deleting.id);
            toast.success("Account deleted");
            void reload();
          } catch (problem) {
            toast.error(getApiErrorMessage(problem, "Could not delete the account."));
          }
        }}
      />
    </div>
  );
}

function UserDetails({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error, loading } = useLoad(() => portalApi.adminUserDetails(id), [id]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto sm:ml-auto sm:mr-4">
        {loading && !data ? (
          <LoadingRows rows={3} />
        ) : error || !data ? (
          <ErrorNote message={error ?? "Not found."} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{data.user.full_name}</DialogTitle>
              <DialogDescription>
                {data.user.username} · {data.user.email || "no email"} · {data.user.role}
                {" · joined "}
                {relativeTime(data.user.date_joined)}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap gap-2">
              <ActiveBadge active={data.user.is_active} labels={["Active", "Deactivated"]} />
              {!data.user.approved && <Badge variant="warning">Pending approval</Badge>}
              <Badge variant="outline">
                Last sign-in: {data.user.last_login ? relativeTime(data.user.last_login) : "never"}
              </Badge>
            </div>
            {data.profile && (
              <section className="rounded-lg border border-border p-4 text-sm">
                <h3 className="font-semibold">Profile ({data.profile.completion}% complete)</h3>
                <p className="text-muted-foreground">
                  {[data.profile.headline, data.profile.location, data.profile.phone]
                    .filter(Boolean)
                    .join(" · ") || "No details yet"}
                </p>
                {data.profile.skills.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    Skills: {data.profile.skills.join(", ")}
                  </p>
                )}
              </section>
            )}
            {data.jobs.length > 0 && (
              <section className="text-sm">
                <h3 className="mb-2 font-semibold">Job posts</h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {data.jobs.map((job) => (
                    <li key={job.id} className="flex justify-between gap-3 p-3">
                      <span>{job.title}</span>
                      <span className="text-muted-foreground">
                        {job.status} · {job.applicants} applicants
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.applications.length > 0 && (
              <section className="text-sm">
                <h3 className="mb-2 font-semibold">Applications</h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {data.applications.map((app) => (
                    <li key={app.id} className="flex justify-between gap-3 p-3">
                      <span>
                        {app.job} · {app.company}
                      </span>
                      <span className="text-muted-foreground">{app.status}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="text-sm">
              <h3 className="mb-2 font-semibold">Recent activity</h3>
              {data.activity.length === 0 ? (
                <p className="text-muted-foreground">No activity recorded.</p>
              ) : (
                <ul className="space-y-2">
                  {data.activity.map((log) => (
                    <li key={log.id}>
                      {log.description}{" "}
                      <span className="text-xs text-muted-foreground">
                        · {relativeTime(log.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
