import { api, getApiBase } from "@/lib/resumeApi";
import { filenameFromDisposition } from "@/lib/download";
import type { UserRole } from "@/lib/resumeApi";

export type CandidateStatus = "new" | "screened" | "shortlisted" | "rejected";

export const STATUS_OPTIONS: Array<{ value: CandidateStatus; label: string }> = [
  { value: "new", label: "New" },
  { value: "screened", label: "Under review" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "rejected", label: "Not selected" },
];

export interface CandidateResume {
  id: number;
  name: string;
  email: string;
  phone: string;
  location: string;
  qualification: string;
  highest_education: string;
  skills: string[];
  experience_months: number;
  experience_years: number;
  predicted_category: string;
  predicted_confidence: number | null;
  linkedin: string;
  github: string;
  portfolio: string;
  visa_status: string;
  source: string;
  status: CandidateStatus;
  status_label: string;
  original_filename: string;
  file_size: number;
  has_file: boolean;
  is_portal_upload: boolean;
  created_at: string;
  updated_at: string;
}

export interface CandidateResumeDetail extends CandidateResume {
  summary: string;
  experience: string;
  education: string;
  projects: string;
  project_titles: string[];
  internships: string;
  certifications: string;
  achievements: string;
  is_studying: boolean;
  parse_warnings: string[];
  status_updated_at: string | null;
  text: string;
  screenings: Array<{
    run_id: number;
    job_title: string;
    score: number;
    rank: number;
    shortlisted: boolean;
    created_at: string;
  }>;
}

export interface PortalResume extends Omit<CandidateResumeDetail, "screenings" | "text"> {
  status_message: string;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface UploadItemResult {
  filename: string;
  status: "created" | "updated" | "duplicate" | "error";
  resume_id: number | null;
  name: string;
  error: string;
}

export interface UploadSummary {
  counts: Record<UploadItemResult["status"], number>;
  items: UploadItemResult[];
}

export interface ScoreComponent {
  score: number;
  weight: number;
  label: string;
}

export interface ScreeningRun {
  id: number;
  job_title: string;
  job_description: string;
  job_location: string;
  job_type: string;
  source: string;
  client_manager: string;
  client_lead: string;
  job_skills: string[];
  required_years: number;
  created_by: string;
  created_at: string;
  result_count: number;
  shortlisted_count: number;
  top_score: number | null;
}

export interface ScreeningResult {
  id: number;
  rank: number;
  score: number;
  breakdown: Record<string, ScoreComponent>;
  matched_skills: string[];
  missing_skills: string[];
  shortlisted: boolean;
  resume: CandidateResume;
}

export interface ScreeningPayload {
  run: ScreeningRun;
  results: ScreeningResult[];
  changed?: number;
}

export interface ScreeningInput {
  job_title?: string;
  job_description: string;
  job_location?: string;
  job_type?: string;
  source?: string;
  client_manager?: string;
  client_lead?: string;
  resume_ids?: number[];
  include_rejected?: boolean;
}

export interface EmailTemplate {
  subject: string;
  body: string;
}

export interface EmailResult {
  delivery: "smtp" | "console";
  sent: Array<{ resume_id: number; email: string }>;
  failed: Array<{ resume_id: number; email: string; error: string }>;
  skipped: Array<{ resume_id: number; name: string; reason: string }>;
}

export interface CountItem {
  label: string;
  count: number;
}

export interface AnalyticsData {
  kpis: {
    total_resumes: number;
    filtered_resumes: number;
    shortlisted: number;
    screening_runs: number;
    mean_score: number | null;
    new_last_7_days: number;
  };
  run: { id: number; job_title: string; created_at: string } | null;
  qualifications: CountItem[];
  skills: CountItem[];
  locations: CountItem[];
  experience: CountItem[];
  scores: CountItem[];
  statuses: Array<CountItem & { key: CandidateStatus }>;
  uploads: CountItem[];
  filters: {
    qualifications: string[];
    sources: string[];
    skills: string[];
    score_buckets: string[];
    runs: Array<{ id: number; job_title: string; created_at: string }>;
  };
}

export interface AnalyticsFilters {
  date?: string;
  qualification?: string;
  skill?: string;
  source?: string;
  score_bucket?: string;
  run?: string;
}

export interface IntegrationStatus {
  email_delivery: "" | "smtp" | "console";
  job_search: boolean;
  google_drive_import: boolean;
  llm: boolean;
  max_upload_mb: number;
  max_files_per_upload: number;
  spacy_ner: boolean;
}

export interface MatchResult {
  score: number;
  components: Record<string, ScoreComponent>;
  matched_skills: string[];
  missing_skills: string[];
  job: { title: string; location: string; skills: string[]; required_years: number };
}

export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  description: string;
  url: string;
  created: string;
  salary_min: number | null;
  salary_max: number | null;
  contract_time: string;
  /** The free job board the listing came from. */
  source?: string;
  match: { score: number; matched_skills: string[]; missing_skills: string[] } | null;
}

export interface AssistantReply {
  reply: string;
  source: "faq" | "ai" | "status" | "chat" | "general" | "fallback";
  topics: string[];
}

export type AssistantStreamEvent =
  | { type: "meta"; source: AssistantReply["source"]; topics: string[] }
  | { type: "delta"; text: string }
  | { type: "error"; error: string }
  | { type: "done" };

/**
 * Ask the assistant and receive its reply as it is written. Calls `onEvent` for every
 * newline-delimited JSON event. Uses fetch rather than axios because axios cannot stream
 * response bodies in the browser.
 */
async function streamAssistant(
  message: string,
  history: Array<{ role: string; content: string }>,
  onEvent: (event: AssistantStreamEvent) => void,
  signal?: AbortSignal,
) {
  const token = typeof window === "undefined" ? null : localStorage.getItem("token");
  const response = await fetch(`${getApiBase()}/api/recruiting/assistant/stream/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Token ${token}` } : {}),
    },
    body: JSON.stringify({ message, history }),
    signal,
  });
  if (!response.ok || !response.body) {
    let detail = `The assistant could not answer (HTTP ${response.status}).`;
    try {
      const data = (await response.json()) as { error?: string; detail?: string };
      detail = data.error || data.detail || detail;
    } catch {
      /* keep the generic message */
    }
    throw new Error(detail);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as AssistantStreamEvent);
      newline = buffer.indexOf("\n");
    }
    if (done) break;
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as AssistantStreamEvent);
}

export interface AssistantGreeting {
  greeting: string;
  topics: Array<{ id: string; title: string }>;
  ai_enabled: boolean;
}

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  is_staff: boolean;
  is_active: boolean;
  role: UserRole;
  date_joined: string;
  last_login: string | null;
  resume_count: number;
  candidate_resume_count: number;
}

export interface PoolQuery {
  page?: number;
  page_size?: number;
  search?: string;
  status?: string;
  qualification?: string;
  source?: string;
  skill?: string;
  ordering?: string;
  ids?: string;
}

function clean<T extends object>(params: T) {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ""),
  );
}

async function getFile(url: string, params?: Record<string, unknown>) {
  const response = await api.get<Blob>(url, { params, responseType: "blob" });
  return {
    blob: response.data,
    filename: filenameFromDisposition(
      response.headers["content-disposition"] as string | undefined,
      "download",
    ),
  };
}

/** Axios returns JSON error bodies as Blobs for blob requests; turn them back into objects. */
export async function readBlobError(error: unknown): Promise<unknown> {
  const response = (error as { response?: { data?: unknown } })?.response;
  if (response?.data instanceof Blob) {
    try {
      response.data = JSON.parse(await response.data.text());
    } catch {
      /* keep the original error */
    }
  }
  return error;
}

export const recruitingApi = {
  status: async () => (await api.get<IntegrationStatus>("/api/recruiting/status/")).data,

  listResumes: async (query: PoolQuery) =>
    (
      await api.get<Paginated<CandidateResume>>("/api/recruiting/resumes/", {
        params: clean(query),
      })
    ).data,
  getResume: async (id: number) =>
    (await api.get<CandidateResumeDetail>(`/api/recruiting/resumes/${id}/`)).data,
  updateStatus: async (id: number, status: CandidateStatus) =>
    (await api.patch<CandidateResumeDetail>(`/api/recruiting/resumes/${id}/`, { status })).data,
  deleteResume: async (id: number) => {
    await api.delete(`/api/recruiting/resumes/${id}/`);
  },
  uploadResumes: async (files: File[], source: string, onProgress?: (percent: number) => void) => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    form.append("source", source);
    const response = await api.post<UploadSummary>("/api/recruiting/resumes/upload/", form, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (event) => {
        if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
      },
    });
    return response.data;
  },
  importDrive: async (url: string, source: string) =>
    (await api.post<UploadSummary>("/api/recruiting/resumes/import-drive/", { url, source })).data,
  resumeFile: (id: number) => getFile(`/api/recruiting/resumes/${id}/file/`),
  exportPool: (query: PoolQuery) => getFile("/api/recruiting/resumes/export/", clean(query)),
  toBuilder: async (id: number) =>
    (await api.post<{ resume_id: number }>(`/api/recruiting/resumes/${id}/to-builder/`, {})).data,

  listRuns: async () =>
    (await api.get<{ results: ScreeningRun[] }>("/api/recruiting/screenings/")).data.results,
  createRun: async (input: ScreeningInput) =>
    (await api.post<ScreeningPayload>("/api/recruiting/screenings/", input)).data,
  getRun: async (id: number) =>
    (await api.get<ScreeningPayload>(`/api/recruiting/screenings/${id}/`)).data,
  deleteRun: async (id: number) => {
    await api.delete(`/api/recruiting/screenings/${id}/`);
  },
  shortlistRange: async (id: number, min_score: number, max_score: number, top_n: number) =>
    (
      await api.post<ScreeningPayload>(`/api/recruiting/screenings/${id}/shortlist/`, {
        min_score,
        max_score,
        top_n,
      })
    ).data,
  setShortlisted: async (id: number, result_ids: number[], shortlisted: boolean) =>
    (
      await api.post<ScreeningPayload>(`/api/recruiting/screenings/${id}/shortlist/`, {
        result_ids,
        shortlisted,
      })
    ).data,
  exportRun: (id: number, scope: "all" | "shortlisted" | "selected", ids: number[] = []) =>
    getFile(`/api/recruiting/screenings/${id}/export/`, {
      scope,
      ...(ids.length ? { ids: ids.join(",") } : {}),
    }),

  emailTemplates: async () =>
    (
      await api.get<{
        templates: Record<"shortlisted" | "rejected", EmailTemplate>;
        delivery: IntegrationStatus["email_delivery"];
      }>("/api/recruiting/emails/templates/")
    ).data,
  sendEmails: async (payload: {
    kind: "shortlisted" | "rejected";
    resume_ids: number[];
    subject: string;
    body: string;
  }) => (await api.post<EmailResult>("/api/recruiting/emails/send/", payload)).data,

  analytics: async (filters: AnalyticsFilters) =>
    (await api.get<AnalyticsData>("/api/recruiting/analytics/", { params: clean(filters) })).data,

  myResume: async () =>
    (await api.get<{ resume: PortalResume | null }>("/api/recruiting/me/resume/")).data.resume,
  uploadMyResume: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const response = await api.post<{ resume: PortalResume; outcome: string }>(
      "/api/recruiting/me/resume/",
      form,
      { headers: { "Content-Type": "multipart/form-data" } },
    );
    return response.data;
  },
  deleteMyResume: async () => {
    await api.delete("/api/recruiting/me/resume/");
  },
  myResumeFile: () => getFile("/api/recruiting/me/resume/file/"),
  myResumeToBuilder: async () =>
    (await api.post<{ resume_id: number }>("/api/recruiting/me/resume/to-builder/", {})).data,
  matchJob: async (job_description: string, job_title = "") =>
    (await api.post<MatchResult>("/api/recruiting/me/match/", { job_description, job_title })).data,
  searchJobs: async (params: { title: string; skills: string; location: string }) =>
    (
      await api.post<{ results: JobListing[]; has_resume: boolean }>(
        "/api/recruiting/me/jobs/",
        params,
      )
    ).data,

  assistantGreeting: async () =>
    (await api.get<AssistantGreeting>("/api/recruiting/assistant/")).data,
  askAssistant: async (message: string, history: Array<{ role: string; content: string }>) =>
    (await api.post<AssistantReply>("/api/recruiting/assistant/", { message, history })).data,
  streamAssistant,

  listUsers: async (search: string) =>
    (await api.get<{ results: AdminUser[] }>("/api/auth/users/", { params: clean({ search }) }))
      .data.results,
  setUserRole: async (id: number, role: "candidate" | "recruiter") =>
    (await api.patch<AdminUser>(`/api/auth/users/${id}/`, { role })).data,
  deleteUser: async (id: number) => {
    await api.delete(`/api/auth/users/${id}/`);
  },
};
