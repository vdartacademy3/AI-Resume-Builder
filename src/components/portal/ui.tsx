import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock3,
  Gift,
  Loader2,
  PartyPopper,
  Star,
  Undo2,
} from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import type { ApplicationStatus } from "@/lib/portalApi";
import { cn } from "@/lib/utils";

const APP_STATUS: Record<
  ApplicationStatus,
  {
    variant: "secondary" | "default" | "success" | "destructive" | "warning" | "outline";
    icon: typeof CircleDot;
  }
> = {
  applied: { variant: "secondary", icon: CircleDot },
  under_review: { variant: "default", icon: Clock3 },
  shortlisted: { variant: "success", icon: Star },
  interview: { variant: "warning", icon: CalendarClock },
  offered: { variant: "success", icon: Gift },
  hired: { variant: "success", icon: PartyPopper },
  rejected: { variant: "destructive", icon: Ban },
  withdrawn: { variant: "outline", icon: Undo2 },
};

/** Application status with an icon and its label (never colour alone). */
export function ApplicationBadge({ status, label }: { status: ApplicationStatus; label: string }) {
  const style = APP_STATUS[status] ?? APP_STATUS.applied;
  const Icon = style.icon;
  return (
    <Badge variant={style.variant}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </Badge>
  );
}

export function ActiveBadge({
  active,
  labels = ["Active", "Inactive"],
}: {
  active: boolean;
  labels?: [string, string];
}) {
  return (
    <Badge variant={active ? "success" : "outline"}>
      {active ? (
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      ) : (
        <Ban className="h-3 w-3" aria-hidden="true" />
      )}
      {active ? labels[0] : labels[1]}
    </Badge>
  );
}

/** A dashboard statistic; with `to` the whole card links to the related page. */
export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  to,
  search,
  tone = "primary",
}: {
  label: string;
  value: number | string | null | undefined;
  icon: typeof CircleDot;
  hint?: string;
  to?: string;
  search?: Record<string, string>;
  tone?: "primary" | "success" | "warning" | "danger" | "info" | "muted";
}) {
  const tones = {
    primary: "bg-primary/10 text-primary",
    success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    warning: "bg-amber-500/10 text-amber-600 dark:text-amber-300",
    danger: "bg-destructive/10 text-destructive",
    info: "bg-sky-500/10 text-sky-600 dark:text-sky-300",
    muted: "bg-secondary text-muted-foreground",
  };
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", tones[tone])}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">
        {value === null || value === undefined ? <Skeleton className="h-8 w-14" /> : value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  if (to) {
    return (
      <Link
        to={to}
        search={search}
        className="toon toon-hover block p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {body}
      </Link>
    );
  }
  return <div className="toon p-4">{body}</div>;
}

export function Pager({
  page,
  count,
  pageSize = 20,
  onPage,
}: {
  page: number;
  count: number;
  pageSize?: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (count <= pageSize) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-2 text-sm">
      <span className="text-muted-foreground">
        Page {page} of {pages} · {count} total
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft /> Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-16 w-full" />
      ))}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
    >
      <span>{message}</span>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Confirmation dialog for destructive or important actions. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Pill-style tabs; the caller keeps the active tab (usually in the URL). */
export function TabBar<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: Array<{ value: T; label: string; icon?: typeof CircleDot }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-border bg-card p-1 sm:rounded-full"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={value === tab.value}
            onClick={() => onChange(tab.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === tab.value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
