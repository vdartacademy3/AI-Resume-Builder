import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Download, ScrollText, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { Input } from "@/components/ui/input";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState, FilterSelect } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows, Pager } from "@/components/portal/ui";
import { formatDateTime, useLoad } from "@/components/portal/hooks";
import { portalApi } from "@/lib/portalApi";

export const Route = createFileRoute("/activity-logs")({
  component: () => (
    <RoleGate require="admin">
      <ActivityLogs />
    </RoleGate>
  ),
});

const AREA_LABEL: Record<string, string> = {
  admin: "Administration",
  application: "Applications",
  external: "External search",
  interview: "Interviews",
  job: "Job posts",
  profile: "Profiles",
  report: "Reports",
  resume: "Resumes",
  user: "Accounts",
};

function ActivityLogs() {
  const [action, setAction] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useLoad(
    () => portalApi.activity({ action, search: query, page, page_size: 50 }),
    [action, query, page],
  );
  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Activity logs"
      description="An audit trail of sign-ups, job posts, applications, decisions, external searches and administrator actions."
    >
      <form
        className="toon grid gap-3 p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          setQuery(search);
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor="log-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="log-search"
              className="pl-9"
              placeholder="User or description, then press Enter"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <FilterSelect
          id="log-area"
          label="Area"
          value={action}
          options={(data?.actions ?? Object.keys(AREA_LABEL)).map((value) => ({
            value,
            label: AREA_LABEL[value] ?? value,
          }))}
          onChange={(value) => {
            setPage(1);
            setAction(value);
          }}
        />
      </form>
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void portalApi
              .exportActivity({ action, search: query })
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
          icon={<ScrollText className="h-5 w-5" />}
          title="No activity found"
          message="Actions across the platform are recorded here."
        />
      ) : (
        data && (
          <>
            <ul className="space-y-2 md:hidden">
              {data.results.map((log) => (
                <li key={log.id} className="toon p-3 text-sm">
                  <p>{log.description}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {log.actor_name || "system"} · {formatDateTime(log.created_at)} ·{" "}
                    <code>{log.action}</code>
                  </p>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-4 py-3 font-medium">When</th>
                    <th className="px-4 py-3 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Action</th>
                    <th className="px-4 py-3 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((log) => (
                    <tr key={log.id} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-4 py-2.5">{log.actor_name || "system"}</td>
                      <td className="px-4 py-2.5">
                        <code className="text-xs">{log.action}</code>
                      </td>
                      <td className="px-4 py-2.5">{log.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} count={data.count} pageSize={50} onPage={setPage} />
          </>
        )
      )}
    </PageShell>
  );
}
