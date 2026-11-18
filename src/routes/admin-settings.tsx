import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { NOTIFICATIONS_CHANGED } from "@/components/portal/pulse";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { useLoad } from "@/components/portal/hooks";
import { portalApi, type PlatformSettings } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";

export const Route = createFileRoute("/admin-settings")({
  component: () => (
    <RoleGate require="admin">
      <AdminSettings />
    </RoleGate>
  ),
});

const TOGGLES: Array<[keyof PlatformSettings, string]> = [
  ["recruiter_approval_required", "Require approval for new recruiters"],
  ["external_search_enabled", "Allow external candidate search"],
  ["job_reports_enabled", "Let candidates report job posts"],
];

function AdminSettings() {
  const { data, error, loading, reload } = useLoad(() => portalApi.settings(), []);
  const [form, setForm] = useState<PlatformSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      // Send only what this page edits, so settings changed elsewhere (for example the
      // integration switches on API Integrations) are never overwritten with stale values.
      const saved = await portalApi.saveSettings({
        recruiter_approval_required: form.recruiter_approval_required,
        external_search_enabled: form.external_search_enabled,
        job_reports_enabled: form.job_reports_enabled,
        eligibility_threshold: form.eligibility_threshold,
        announcement: form.announcement,
      });
      setForm(saved.settings);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); // refresh the announcement banner
      toast.success("Platform settings saved");
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not save the settings."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      eyebrow="Admin Portal"
      title="Platform settings"
      description="Options that apply to everyone. API keys are not set here: they live in the server's .env file."
    >
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading || !form || !data ? (
        <LoadingRows rows={4} />
      ) : (
        <form onSubmit={save} className="toon max-w-3xl space-y-5 p-5">
          {TOGGLES.map(([key, label]) => (
            <div key={key} className="flex items-start gap-3">
              <Checkbox
                id={`setting-${key}`}
                checked={Boolean(form[key])}
                onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                aria-describedby={`${key}-help`}
              />
              <span>
                <label htmlFor={`setting-${key}`} className="font-medium">
                  {label}
                </label>
                <span id={`${key}-help`} className="block text-sm text-muted-foreground">
                  {data.help[key]}
                </span>
              </span>
            </div>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor="threshold">Eligibility threshold (match score 0–100)</Label>
            <Input
              id="threshold"
              type="number"
              min={0}
              max={100}
              className="max-w-32"
              value={form.eligibility_threshold}
              onChange={(e) => setForm({ ...form, eligibility_threshold: Number(e.target.value) })}
              aria-describedby="threshold-help"
            />
            <p id="threshold-help" className="text-sm text-muted-foreground">
              {data.help.eligibility_threshold} Applies to new applications.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="announcement">Announcement</Label>
            <Input
              id="announcement"
              maxLength={300}
              value={form.announcement}
              placeholder="e.g. Campus hiring drive on 20 November"
              onChange={(e) => setForm({ ...form, announcement: e.target.value })}
              aria-describedby="announcement-help"
            />
            <p id="announcement-help" className="text-sm text-muted-foreground">
              {data.help.announcement}
            </p>
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Save settings
          </Button>
        </form>
      )}
    </PageShell>
  );
}
