/** Sentinel for "All" in filter selects (Radix Select does not allow empty values). */
export const ALL = "__all__";

/** Status tone for a 0-100 score; always shown together with the number. */
export function scoreTone(score: number) {
  if (score >= 70) return "bg-emerald-500";
  if (score >= 40) return "bg-amber-500";
  return "bg-rose-500";
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Where resumes come from (the original parser's "Source" field). */
export const SOURCES = [
  "CEIPAL",
  "LinkedIn",
  "Naukri",
  "Indeed",
  "Referral",
  "Campus drive",
  "Company website",
  "Other",
];

export const JOB_TYPES = ["Full-time", "Part-time", "Contract", "Internship", "Remote"];

/** Session storage key used to hand selected candidates from the talent pool to screening. */
export const SCREEN_SELECTION_KEY = "screening-selection";
