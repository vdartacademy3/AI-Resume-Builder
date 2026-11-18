import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  BadgeCheck,
  BookOpen,
  CircleDashed,
  CircleSlash,
  KeyRound,
  Loader2,
  PlugZap,
  PowerOff,
  Save,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { FilterSelect } from "@/components/recruiting/widgets";
import { ErrorNote, LoadingRows } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import {
  portalApi,
  type IntegrationCard,
  type IntegrationKey,
  type IntegrationsPayload,
  type IntegrationStatus,
} from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin-integrations")({
  component: () => (
    <RoleGate require="admin">
      <Integrations />
    </RoleGate>
  ),
});

const STATUS: Record<
  IntegrationStatus,
  { variant: "success" | "default" | "outline" | "warning" | "secondary"; icon: typeof BadgeCheck }
> = {
  connected: { variant: "success", icon: BadgeCheck },
  configured: { variant: "default", icon: BadgeCheck },
  not_configured: { variant: "warning", icon: CircleSlash },
  optional: { variant: "outline", icon: CircleDashed },
  disabled: { variant: "secondary", icon: PowerOff },
};

function StatusBadge({ card }: { card: IntegrationCard }) {
  const style = STATUS[card.status];
  const Icon = style.icon;
  return (
    <Badge variant={style.variant}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {card.status_label}
    </Badge>
  );
}

const GROUP_NOTES: Record<string, string> = {
  "External candidate sourcing":
    "Recruiters search these from Browse Candidates > External. Results are real public profiles.",
  "Live job search":
    "Job seekers see these together under Browse Jobs > From job boards. Each board is fetched separately, so one being down does not stop the others.",
};

function Integrations() {
  const { data, setData, error, loading, reload } = useLoad(() => portalApi.integrations(), []);

  const groups = data
    ? data.cards.reduce<Array<[string, IntegrationCard[]]>>((list, card) => {
        const found = list.find(([name]) => name === card.group);
        if (found) found[1].push(card);
        else list.push([card.group, [card]]);
        return list;
      }, [])
    : [];

  return (
    <PageShell
      eyebrow="Admin Portal"
      title="API integrations"
      description="Every external service the platform uses, its status and how to set it up. Keys stay in the server's .env file; only the last four characters are shown."
      actions={
        <Button asChild variant="outline">
          <Link to="/admin-settings">Platform settings</Link>
        </Button>
      }
    >
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows rows={5} />
      ) : (
        data && (
          <>
            {groups.map(([group, cards]) => (
              <section key={group} aria-labelledby={`group-${group}`} className="space-y-3">
                <div>
                  <h2 id={`group-${group}`} className="font-display text-lg font-bold">
                    {group}
                  </h2>
                  {GROUP_NOTES[group] && (
                    <p className="text-sm text-muted-foreground">{GROUP_NOTES[group]}</p>
                  )}
                </div>
                {group === "Live job search" && <CountrySetting data={data} onSaved={setData} />}
                <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {cards.map((card) => (
                    <li key={card.key}>
                      <IntegrationCardView card={card} onChange={setData} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <RecentSearches data={data} />
          </>
        )
      )}
    </PageShell>
  );
}

function CountrySetting({
  data,
  onSaved,
}: {
  data: IntegrationsPayload;
  onSaved: (payload: IntegrationsPayload) => void;
}) {
  const [value, setValue] = useState(data.job_settings.value);
  const [busy, setBusy] = useState(false);
  const save = async (next: string) => {
    setBusy(true);
    try {
      onSaved(await portalApi.updateIntegrations({ job_search_country: next }));
      toast.success(
        next ? `Job search country set to ${next}` : "Using JOB_SEARCH_COUNTRY from .env",
      );
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not save the country."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="toon flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
      <div className="flex-1 sm:max-w-xs">
        <FilterSelect
          id="job-country"
          label={`${data.job_settings.name} (JOB_SEARCH_COUNTRY)`}
          value={value}
          allLabel="Use the .env value"
          options={data.countries.map((name) => ({ value: name, label: name }))}
          onChange={setValue}
        />
      </div>
      <Button onClick={() => void save(value)} disabled={busy || value === data.job_settings.value}>
        {busy ? <Loader2 className="animate-spin" /> : <Save />} Save country
      </Button>
      <p className="text-xs text-muted-foreground sm:flex-1">
        Now: <strong>{data.job_settings.value || "no country (worldwide)"}</strong>.{" "}
        {data.job_settings.description}
      </p>
    </div>
  );
}

function KeyList({ title, keys }: { title: string; keys: IntegrationKey[] }) {
  if (keys.length === 0) return null;
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <ul className="space-y-1">
        {keys.map((key) => (
          <li key={key.name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <code className="flex items-center gap-1.5 break-all text-xs">
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {key.name}
            </code>
            <span
              className={cn(
                "font-mono text-xs",
                key.set ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {key.set ? key.masked || "set" : "not set"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IntegrationCardView({
  card,
  onChange,
}: {
  card: IntegrationCard;
  onChange: (payload: IntegrationsPayload) => void;
}) {
  const [busy, setBusy] = useState<"toggle" | "test" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const toggle = async () => {
    setBusy("toggle");
    try {
      onChange(await portalApi.updateIntegrations({ enabled: { [card.key]: !card.enabled } }));
      toast.success(`${card.name} turned ${card.enabled ? "off" : "on"}`);
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not change the integration."));
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy("test");
    setResult(null);
    try {
      const outcome = await portalApi.testIntegration(card.key);
      setResult({ ok: outcome.ok, message: outcome.message });
      onChange(outcome.payload);
    } catch (problem) {
      setResult({ ok: false, message: getApiErrorMessage(problem, "The test failed.") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      className={cn("toon flex h-full flex-col gap-3 p-4", !card.enabled && "opacity-80")}
      aria-label={card.name}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{card.name}</h3>
          <div className="mt-1">
            <StatusBadge card={card} />
          </div>
        </div>
        {card.toggleable && (
          <button
            type="button"
            role="switch"
            aria-checked={card.enabled}
            aria-label={`${card.enabled ? "Turn off" : "Turn on"} ${card.name}`}
            disabled={busy !== null}
            onClick={() => void toggle()}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
              card.enabled ? "bg-primary" : "bg-muted-foreground/40",
            )}
          >
            <span
              className={cn(
                "inline-block h-5 w-5 rounded-full bg-background shadow transition-transform",
                card.enabled ? "translate-x-5" : "translate-x-0",
              )}
            />
          </button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{card.description}</p>

      {card.required_keys.length + card.optional_keys.length > 0 ? (
        <div className="space-y-2 rounded-lg bg-secondary/50 p-3">
          <KeyList title="Required keys" keys={card.required_keys} />
          <KeyList title="Optional keys" keys={card.optional_keys} />
        </div>
      ) : (
        <p className="rounded-lg bg-secondary/50 p-3 text-xs text-muted-foreground">
          No API key needed.
        </p>
      )}

      {card.settings.length > 0 && (
        <ul className="space-y-1 text-xs">
          {card.settings.map((setting) => (
            <li key={setting.name} className="flex flex-wrap items-center gap-1.5">
              <Settings2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <code>{setting.name}</code>
              <span className="font-medium">{setting.value}</span>
              <span className="text-muted-foreground">· {setting.description}</span>
            </li>
          ))}
        </ul>
      )}
      {card.details && <p className="text-xs text-muted-foreground">{card.details}</p>}

      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-primary">How to set it up</summary>
        <p className="mt-2 text-muted-foreground">{card.instructions}</p>
        {card.docs && (
          <a
            href={card.docs}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <BookOpen className="h-3.5 w-3.5" /> Provider documentation
          </a>
        )}
      </details>

      {result && (
        <p
          role="status"
          className={cn(
            "rounded-lg p-2 text-xs",
            result.ok
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "bg-destructive/10 text-destructive",
          )}
        >
          {result.message}
        </p>
      )}

      {card.testable && card.enabled && (
        <div className="mt-auto pt-1">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void test()}
            disabled={busy !== null}
            aria-label={`Test ${card.name}`}
          >
            {busy === "test" ? <Loader2 className="animate-spin" /> : <PlugZap />} Test connection
          </Button>
        </div>
      )}
    </article>
  );
}

function RecentSearches({ data }: { data: IntegrationsPayload }) {
  return (
    <section aria-labelledby="searches-heading" className="space-y-3">
      <h2 id="searches-heading" className="font-display text-lg font-bold">
        Recent external candidate searches
      </h2>
      {data.recent_external_searches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No external searches yet.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card text-sm">
          {data.recent_external_searches.map((log) => (
            <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0 break-words">
                <span className="font-medium">{log.user_name || "—"}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {Object.entries(log.query)
                    .filter(([, value]) => value && (!Array.isArray(value) || value.length))
                    .map(
                      ([key, value]) =>
                        `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`,
                    )
                    .join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {log.success ? (
                  `${log.result_count} results`
                ) : (
                  <span className="text-destructive">{log.error || "Failed"}</span>
                )}
                {" · "}
                {relativeTime(log.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
