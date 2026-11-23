import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Briefcase,
  Building2,
  Check,
  ClipboardList,
  Loader2,
  Save,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { ErrorNote, LoadingRows, StatCard } from "@/components/portal/ui";
import { formatDateTime, useLoad } from "@/components/portal/hooks";
import { portalApi } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";

export const Route = createFileRoute("/organization")({
  component: () => (
    <RoleGate require="recruiter">
      <Organization />
    </RoleGate>
  ),
});

function Organization() {
  const { data, setData, error, loading, reload } = useLoad(() => portalApi.organization(), []);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deciding, setDeciding] = useState<number | null>(null);
  const decide = async (id: number, approve: boolean, username: string) => {
    setDeciding(id);
    try {
      setData(await portalApi.decideMember(id, approve));
      toast.success(approve ? `${username} can now use the workspace` : `${username} was declined`);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not update the request."));
    } finally {
      setDeciding(null);
    }
  };
  const pending = data?.members.filter((member) => !member.approved).length ?? 0;
  useEffect(() => {
    if (data) setName(data.organization.name);
  }, [data]);

  const rename = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      setData(await portalApi.renameOrganization(name.trim()));
      toast.success("Workspace renamed");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not rename the workspace."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      eyebrow="Recruiter Portal"
      title="My organisation"
      description="Your company's private workspace. Everyone with your company email shares its jobs and candidates; other companies never see them."
    >
      {error ? (
        <ErrorNote message={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <LoadingRows rows={3} />
      ) : (
        data && (
          <>
            <section className="toon flex flex-col gap-4 p-5 md:flex-row md:items-end md:justify-between">
              <div className="flex items-start gap-3">
                <span className="toon-icon">
                  <Building2 className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="font-display text-xl font-bold">{data.organization.name}</h2>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {data.organization.domain
                      ? `Recruiters sign in with an @${data.organization.domain} address.`
                      : "Personal workspace: change your email to your company address in Settings to join your company's workspace."}
                  </p>
                </div>
              </div>
              <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="org-name">Workspace name</Label>
                  <Input
                    id="org-name"
                    value={name}
                    maxLength={150}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={
                    saving || name.trim().length < 2 || name.trim() === data.organization.name
                  }
                >
                  {saving ? <Loader2 className="animate-spin" /> : <Save />} Rename
                </Button>
              </form>
            </section>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Recruiters" value={data.members.length} icon={Users} />
              <StatCard
                label="Open jobs"
                value={data.stats.open_jobs}
                icon={Briefcase}
                tone="success"
                hint={`${data.stats.jobs} posted in total`}
                to="/manage-jobs"
              />
              <StatCard
                label="Applications"
                value={data.stats.applications}
                icon={ClipboardList}
                tone="info"
                to="/candidate-tracking"
              />
              <StatCard
                label="Talent pool uploads"
                value={data.stats.pool}
                icon={Users}
                tone="muted"
                to="/talent-pool"
              />
            </div>

            <section className="toon p-5" aria-labelledby="team-heading">
              <h2 id="team-heading" className="font-display text-lg font-bold">
                Recruiters in this workspace
              </h2>
              {pending > 0 && (
                <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
                  {pending} {pending === 1 ? "person is" : "people are"} waiting to join. Only
                  approve people you know work at your company.
                </p>
              )}
              <ul className="mt-3 divide-y divide-border">
                {data.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="font-medium">{member.username}</span>
                      {member.is_me && (
                        <Badge variant="secondary" className="ml-2">
                          You
                        </Badge>
                      )}
                      <span className="block truncate text-xs text-muted-foreground">
                        {member.email}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {!member.approved && <Badge variant="warning">Asked to join</Badge>}
                      {member.job_count} {member.job_count === 1 ? "job" : "jobs"} · joined{" "}
                      {formatDateTime(member.date_joined)}
                      {!member.approved && !member.is_me && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => void decide(member.id, true, member.username)}
                            disabled={deciding !== null}
                            aria-label={`Approve ${member.username}`}
                          >
                            {deciding === member.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <Check />
                            )}
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void decide(member.id, false, member.username)}
                            disabled={deciding !== null}
                            aria-label={`Decline ${member.username}`}
                          >
                            <X /> Decline
                          </Button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )
      )}
    </PageShell>
  );
}
