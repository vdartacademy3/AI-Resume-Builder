import { useRef, useState, type ReactNode } from "react";
import { CheckCircle2, CircleDot, Clock3, UploadCloud, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CandidateStatus, ScoreComponent } from "@/lib/recruitingApi";
import { cn } from "@/lib/utils";
import { ALL, scoreTone } from "./format";

const STATUS_STYLE: Record<
  CandidateStatus,
  { variant: "secondary" | "default" | "success" | "destructive"; icon: typeof CircleDot }
> = {
  new: { variant: "secondary", icon: CircleDot },
  screened: { variant: "default", icon: Clock3 },
  shortlisted: { variant: "success", icon: CheckCircle2 },
  rejected: { variant: "destructive", icon: XCircle },
};

/** Candidate status with an icon and label (never color alone). */
export function StatusBadge({ status, label }: { status: CandidateStatus; label: string }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.new;
  const Icon = style.icon;
  return (
    <Badge variant={style.variant}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </Badge>
  );
}

/** Horizontal meter for a 0-100 score with its value as text. */
export function ScoreMeter({ score, className }: { score: number; className?: string }) {
  const value = Math.max(0, Math.min(100, score));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div
        className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-label="Match score"
      >
        <div
          className={cn("h-full rounded-full", scoreTone(value))}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="w-12 text-right text-sm font-semibold tabular-nums">
        {value.toFixed(1)}%
      </span>
    </div>
  );
}

/** Explains how a match score was calculated. */
export function ScoreBreakdown({ components }: { components: Record<string, ScoreComponent> }) {
  const entries = Object.entries(components);
  if (!entries.length) return null;
  return (
    <dl className="space-y-2">
      {entries.map(([key, component]) => (
        <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <dt className="text-xs text-muted-foreground">
            {component.label}{" "}
            <span className="text-[0.7rem]">({Math.round(component.weight * 100)}% weight)</span>
          </dt>
          <dd>
            <ScoreMeter score={component.score} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function SkillChips({
  skills,
  variant = "secondary",
  limit = 12,
}: {
  skills: string[];
  variant?: "secondary" | "success" | "warning" | "outline";
  limit?: number;
}) {
  if (!skills.length) return <span className="text-xs text-muted-foreground">None</span>;
  const shown = skills.slice(0, limit);
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((skill) => (
        <Badge key={skill} variant={variant}>
          {skill}
        </Badge>
      ))}
      {skills.length > limit && <Badge variant="outline">+{skills.length - limit} more</Badge>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="toon p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {icon && <span className="text-primary">{icon}</span>}
      </div>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: ReactNode;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center">
      <span className="toon-icon">{icon}</span>
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{message}</p>
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Filter dropdown with an "All" option (Radix Select does not allow empty values). */
export function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
  allLabel = "All",
  formLabel = false,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  allLabel?: string;
  /** Use the regular form-field label style (for forms) instead of the small filter style. */
  formLabel?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={id}
        className={
          formLabel
            ? "text-sm font-medium leading-none"
            : "text-xs font-medium text-muted-foreground"
        }
      >
        {label}
      </label>
      <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? "" : next)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Drag-and-drop file picker with keyboard support. */
export function FileDropzone({
  accept,
  multiple = false,
  disabled = false,
  hint,
  onFiles,
}: {
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  hint: string;
  onFiles: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        dragging
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/50 hover:bg-secondary/40",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <UploadCloud className="h-8 w-8 text-primary" aria-hidden="true" />
      <p className="mt-2 text-sm font-semibold">
        Drag and drop {multiple ? "files" : "a file"} here, or click to browse
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) onFiles(files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
