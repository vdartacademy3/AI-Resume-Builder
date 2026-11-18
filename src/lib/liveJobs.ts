import type { LiveJob } from "@/lib/portalApi";

export function formatLiveSalary(job: LiveJob) {
  if (job.salary_text) return job.salary_text;
  const { salary_min: low, salary_max: high } = job;
  if (!low && !high) return "";
  const currency = job.salary_currency || "";
  const format = (value: number) =>
    new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
  if (low && high && low !== high) return `${currency} ${format(low)} – ${format(high)}`.trim();
  return `${currency} ${format((low || high) as number)}`.trim();
}

/** Remote roles say who may apply; on-site roles say where the job is. */
export function placeLabel(job: LiveJob) {
  if (job.work_mode === "remote") {
    // The boards' location rule may already start with "Remote · ".
    const rule = job.location.replace(/^remote\s*·\s*/i, "").trim();
    if (!rule || /^(worldwide|anywhere)$/i.test(rule)) return "Remote · worldwide";
    return `Remote · open to ${rule}`;
  }
  return `${job.work_mode_label || "On site"} · ${job.location || "Location not given"}`;
}
