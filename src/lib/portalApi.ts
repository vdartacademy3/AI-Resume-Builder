import { api } from "@/lib/resumeApi";
import { filenameFromDisposition, saveBlob } from "@/lib/download";
import type { PortalResume, ScoreComponent } from "@/lib/recruitingApi";

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export type JobStatus = "draft" | "open" | "closed";
export type EmploymentType = "full_time" | "part_time" | "contract" | "internship";
export type WorkMode = "onsite" | "remote" | "hybrid";
export type ApplicationStatus =
  | "applied"
  | "under_review"
  | "shortlisted"
  | "email_sent"
  | "interview_scheduled"
  | "interviewed"
  | "assessment_pending"
  | "selected"
  | "offer_sent"
  | "offer_accepted"
  | "hired"
  | "rejected"
  | "on_hold"
  | "withdrawn";

/** Every recruitment stage, in order (rejected, on hold and withdrawn can happen anytime). */
export const APPLICATION_STATUS: Array<{ value: ApplicationStatus; label: string }> = [
  { value: "applied", label: "Applied" },
  { value: "under_review", label: "Under review" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "email_sent", label: "Email sent" },
  { value: "interview_scheduled", label: "Interview scheduled" },
  { value: "interviewed", label: "Interviewed" },
  { value: "assessment_pending", label: "Assessment pending" },
  { value: "selected", label: "Selected" },
  { value: "offer_sent", label: "Offer sent" },
  { value: "offer_accepted", label: "Offer accepted" },
  { value: "hired", label: "Hired" },
  { value: "rejected", label: "Rejected" },
  { value: "on_hold", label: "On hold" },
  { value: "withdrawn", label: "Withdrawn" },
];

/** The forward path drawn as a progress tracker. */
export const JOURNEY: ApplicationStatus[] = [
  "applied",
  "under_review",
  "shortlisted",
  "email_sent",
  "interview_scheduled",
  "interviewed",
  "assessment_pending",
  "selected",
  "offer_sent",
  "offer_accepted",
  "hired",
];

/** Stages a candidate may still withdraw from (mirrors the server). */
export const WITHDRAWABLE: ApplicationStatus[] = [
  "applied",
  "under_review",
  "shortlisted",
  "email_sent",
  "interview_scheduled",
  "interviewed",
  "assessment_pending",
  "on_hold",
];

export const statusLabel = (status: string) =>
  APPLICATION_STATUS.find((s) => s.value === status)?.label ?? status;

export const EMPLOYMENT_TYPES: Array<{ value: EmploymentType; label: string }> = [
  { value: "full_time", label: "Full time" },
  { value: "part_time", label: "Part time" },
  { value: "contract", label: "Contract" },
  { value: "internship", label: "Internship" },
];

export const WORK_MODES: Array<{ value: WorkMode; label: string }> = [
  { value: "onsite", label: "On site" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
];

export interface JobPost {
  id: number;
  title: string;
  company: string;
  description: string;
  location: string;
  employment_type: EmploymentType;
  employment_type_label: string;
  work_mode: WorkMode;
  work_mode_label: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  experience_min: number;
  experience_max: number | null;
  qualifications: string;
  skills: string[];
  eligibility: string;
  openings: number;
  closes_on: string | null;
  status: JobStatus;
  status_label: string;
  hidden_by_admin: boolean;
  recruiter: number;
  recruiter_name: string;
  application_count: number | null;
  open_report_count: number | null;
  my_application: { id: number; status: ApplicationStatus } | null;
  saved: boolean;
  created_at: string;
  updated_at: string;
  can_manage?: boolean;
  application_stats?: Partial<Record<ApplicationStatus, number>>;
  my_match?: {
    score: number;
    eligible: boolean;
    reasons: string[];
    matched_skills: string[];
    missing_skills: string[];
  };
}

export type JobInput = Partial<
  Pick<
    JobPost,
    | "title"
    | "company"
    | "description"
    | "location"
    | "employment_type"
    | "work_mode"
    | "salary_min"
    | "salary_max"
    | "salary_currency"
    | "experience_min"
    | "experience_max"
    | "qualifications"
    | "skills"
    | "eligibility"
    | "openings"
    | "closes_on"
    | "status"
  >
> & { hidden_by_admin?: boolean };

export interface Interview {
  id: number;
  application_id: number;
  scheduled_at: string;
  duration_minutes: number;
  mode: "video" | "phone" | "onsite";
  mode_label: string;
  location: string;
  notes: string;
  status: "scheduled" | "completed" | "cancelled";
  status_label: string;
  job_title: string;
  company: string;
  candidate_name: string;
  created_at: string;
}

export interface Application {
  id: number;
  job: {
    id: number;
    title: string;
    company: string;
    location: string;
    status: JobStatus;
    is_public: boolean;
  };
  candidate: {
    id: number;
    username: string;
    name: string;
    job_status?: CandidateJobStatus | "";
    job_status_label?: string;
    email: string;
    phone: string;
    location: string;
    headline: string;
    skills: string[];
    years_experience: number;
    contact_hidden: boolean;
  };
  resume: {
    id: number;
    name: string;
    original_filename: string;
    has_file: boolean;
    skills: string[];
    experience_years: number;
    highest_education: string;
  } | null;
  cover_letter: string;
  status: ApplicationStatus;
  status_label: string;
  history: Array<{
    status: ApplicationStatus;
    at: string;
    by: string;
    by_name?: string;
    note?: string;
  }>;
  conversation?: {
    messages: number;
    unread_for_candidate: number;
    pending_suggestions: number;
    needs_action: boolean;
    last_at: string | null;
  };
  match_score: number | null;
  match: {
    components?: Record<string, ScoreComponent>;
    matched_skills?: string[];
    missing_skills?: string[];
    reasons?: string[];
  };
  eligible: boolean;
  recruiter_notes: string;
  interviews: Interview[];
  created_at: string;
  updated_at: string;
}

export interface ApplicationRow {
  id: number;
  job_id: number;
  job_title: string;
  company: string;
  candidate: string;
  status: ApplicationStatus;
  status_label: string;
  match_score: number | null;
  eligible: boolean;
  created_at: string;
}

export interface InterviewRow {
  id: number;
  application_id: number;
  scheduled_at: string;
  mode: string;
  location: string;
  job_title: string;
  company: string;
  candidate: string;
}

interface DashboardBase {
  announcement: string;
  unread_notifications: number;
}

export interface CandidateDashboard extends DashboardBase {
  role: "candidate";
  stats: {
    applied: number;
    under_review: number;
    shortlisted: number;
    rejected: number;
    interviews: number;
    available_jobs: number;
  };
  profile_completion: number;
  resume_count: number;
  job_status?: CandidateJobStatus | "";
  has_applied?: boolean;
  recent_applications: ApplicationRow[];
  upcoming_interviews: InterviewRow[];
  recommended_jobs: Array<{
    id: number;
    title: string;
    company: string;
    location: string;
    score: number;
    eligible: boolean;
  }>;
}

export interface RecruiterDashboard extends DashboardBase {
  role: "recruiter";
  pending_approval?: boolean;
  organization?: string;
  organization_domain?: string;
  team_size?: number;
  has_messages?: boolean;
  stats: {
    candidates: number;
    eligible: number;
    applications: number;
    shortlisted: number;
    rejected: number;
    interviews: number;
    active_posts: number;
    closed_posts: number;
  };
  recent_applications: ApplicationRow[];
  upcoming_interviews: InterviewRow[];
  jobs: Array<{
    id: number;
    title: string;
    status: JobStatus;
    applications: number;
    created_at: string;
  }>;
}

export interface AdminDashboard extends DashboardBase {
  role: "admin";
  stats: {
    candidates: number;
    recruiters: number;
    pending_recruiters: number;
    active_jobs: number;
    applications: number;
    shortlisted: number;
    placements: number;
    external_searches: number;
    open_reports: number;
    talent_pool: number;
  };
  activity: { days: string[]; signups: number[]; applications: number[]; jobs: number[] };
  recent_activity: Array<{
    id: number;
    actor: string;
    action: string;
    description: string;
    created_at: string;
  }>;
}

export type Dashboard = CandidateDashboard | RecruiterDashboard | AdminDashboard;

export interface CandidateProfile {
  username: string;
  email: string;
  full_name: string;
  headline: string;
  preferred_role: string;
  availability: Availability | "";
  job_status: CandidateJobStatus | "";
  job_status_updated_at: string | null;
  preferred_work_mode: WorkMode | "";
  preferred_employment_type: EmploymentType | "";
  preferred_locations: string;
  certifications: string[];
  phone: string;
  location: string;
  about: string;
  skills: string[];
  education: Array<{ degree: string; institution: string; year: string; score: string }>;
  experience: Array<{
    title: string;
    company: string;
    start: string;
    end: string;
    description: string;
  }>;
  links: { linkedin?: string; github?: string; portfolio?: string };
  years_experience: number;
  contact_visible: boolean;
  updated_at: string;
  completion: number;
  missing: string[];
}

export type Availability =
  "immediately" | "two_weeks" | "one_month" | "three_months" | "not_looking";

export type CandidateJobStatus = "open_to_work" | "open_to_offers" | "not_looking" | "hired";

/** Where a candidate is in their job search. Hired and not looking are "not available". */
export const JOB_STATUS: Array<{ value: CandidateJobStatus; label: string; hint: string }> = [
  { value: "open_to_work", label: "Open to work", hint: "Actively looking for a job" },
  {
    value: "open_to_offers",
    label: "Open to offers",
    hint: "Employed, but open to the right role",
  },
  { value: "not_looking", label: "Not looking", hint: "Not interested in new roles right now" },
  { value: "hired", label: "Hired", hint: "Recently hired or joined a company" },
];

export const AVAILABILITY: Array<{ value: Availability; label: string }> = [
  { value: "immediately", label: "Available now" },
  { value: "two_weeks", label: "Within 2 weeks" },
  { value: "one_month", label: "Within a month" },
  { value: "three_months", label: "Within 3 months" },
  { value: "not_looking", label: "Not looking right now" },
];

/** A listing from a live job board (Himalayas, Remotive, Jobicy, Arbeitnow or Adzuna). */
export interface LiveJob {
  id: string;
  url: string;
  title: string;
  company: string;
  company_logo: string;
  location: string;
  remote?: boolean;
  work_mode: "remote" | "hybrid" | "onsite";
  work_mode_label: string;
  employment_type?: string;
  employment_label: string;
  category: string;
  experience_level?: string;
  experience_label: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_text: string;
  description?: string;
  excerpt: string;
  source: string;
  created: string;
  expires: string;
  saved: boolean;
}

export interface LiveJobSource {
  key: string;
  name: string;
  ok: boolean;
  count: number;
  note: string;
  error: string;
  cached: boolean;
  skipped?: boolean;
}

export interface LiveJobResults {
  results: LiveJob[];
  count: number;
  page: number;
  page_size: number;
  country: string;
  default_country: string;
  countries: string[];
  sources: LiveJobSource[];
  facets: {
    categories: string[];
    levels: string[];
    work_modes: string[];
    employment_types: string[];
  };
}

/** A candidate registered on the platform, as recruiters see them. */
export interface DirectoryCandidate {
  id: number;
  name: string;
  headline: string;
  preferred_role: string;
  availability: Availability | "";
  availability_label: string;
  location: string;
  skills: string[];
  role_type: "technical" | "non_technical" | "";
  job_status: CandidateJobStatus | "";
  job_status_label: string;
  job_status_updated_at: string | null;
  category: string;
  certifications: string[];
  preferences: { work_mode: string; employment_type: string; locations: string };
  github: string;
  years_experience: number;
  education: string;
  email: string;
  phone: string;
  contact_hidden: boolean;
  resume_id: number | null;
  resume_count: number;
  updated_at: string | null;
  /** Present when the list is evaluated against a job. */
  match?: CandidateMatch;
}

export interface CandidateMatch {
  score: number;
  eligible: boolean;
  matched_skills: string[];
  missing_skills: string[];
  reasons: string[];
  components: Record<string, ScoreComponent>;
}

export interface CandidateAssessment {
  job: { id: number; title: string };
  match: CandidateMatch;
  source: "ai" | "rules";
  summary: string;
  strengths: string[];
  gaps: string[];
  recommendation: "strong fit" | "possible fit" | "not a fit";
  interview_questions: string[];
}

export type EmailKind =
  | "interview_invitation"
  | "interview_scheduling"
  | "follow_up"
  | "offer_letter"
  | "rejection"
  | "general"
  | "reply";

export interface EmailAnalysis {
  interested: boolean;
  not_interested: boolean;
  interview_confirmed: boolean;
  reschedule_requested: boolean;
  offer_accepted: boolean;
  offer_declined: boolean;
  needs_action: boolean;
  suggested_status: string;
  summary: string;
  reasons: string[];
  labels: string[];
  source: "ai" | "rules";
}

export interface CandidateEmail {
  id: number;
  application: number | null;
  resume: number | null;
  direction: "outbound" | "inbound";
  kind: EmailKind;
  kind_label: string;
  channel: "email" | "in_app" | "logged" | "imap";
  channel_label: string;
  subject: string;
  body: string;
  from_email: string;
  to_email: string;
  sent_by_name: string;
  delivery: "sent" | "in_app_only" | "failed" | "received";
  delivery_label: string;
  job_title: string;
  organization_name: string;
  created_at: string;
  /** Recruiters only. */
  error?: string;
  analysis?: Partial<EmailAnalysis>;
  suggested_status?: string;
  suggested_label?: string;
  suggestion?: "" | "pending" | "applied" | "dismissed";
}

export interface Conversation {
  application?: number;
  resume?: number;
  recipient: string;
  delivery: string;
  emails: CandidateEmail[];
}

export interface EmailTemplate {
  kind: EmailKind;
  label: string;
  subject: string;
  body: string;
  suggested_status?: ApplicationStatus | "";
}

export interface OrganizationWorkspace {
  organization: { id: number; name: string; domain: string };
  members: Array<{
    id: number;
    username: string;
    email: string;
    approved: boolean;
    job_count: number;
    date_joined: string;
    is_me: boolean;
  }>;
  stats: { jobs: number; open_jobs: number; applications: number; pool: number };
}

export interface DirectoryCandidateDetail extends DirectoryCandidate {
  about: string;
  education_list: CandidateProfile["education"];
  experience_list: CandidateProfile["experience"];
  links: CandidateProfile["links"];
  resumes: Array<{ id: number; filename: string; created_at: string; has_file: boolean }>;
  applications: Array<{
    id: number;
    job: string;
    status: ApplicationStatus;
    status_label: string;
    created_at: string;
  }>;
}

export type IntegrationStatus =
  "connected" | "configured" | "not_configured" | "optional" | "disabled";

export interface IntegrationKey {
  name: string;
  required: boolean;
  set: boolean;
  masked: string;
}

export interface IntegrationCard {
  key: string;
  name: string;
  group: string;
  description: string;
  status: IntegrationStatus;
  status_label: string;
  toggleable: boolean;
  enabled: boolean;
  testable: boolean;
  required_keys: IntegrationKey[];
  optional_keys: IntegrationKey[];
  settings: Array<{ name: string; value: string; editable: boolean; description: string }>;
  instructions: string;
  docs: string;
  details: string;
}

export interface IntegrationsPayload {
  cards: IntegrationCard[];
  job_settings: { name: string; value: string; editable: boolean; description: string };
  countries: string[];
  recent_external_searches: ExternalSearchLog[];
}

export interface MyResume extends PortalResume {
  application_count: number;
}

export interface Notification {
  id: number;
  title: string;
  message: string;
  link: string;
  is_read: boolean;
  created_at: string;
}

export interface ExternalProvider {
  key: string;
  name: string;
  description: string;
  configured: boolean;
  enabled?: boolean;
  requires_key?: boolean;
  credential: string;
  credential_set: boolean;
  docs: string;
  searches?: number;
  failures?: number;
}

export interface ExternalCandidate {
  id: string;
  provider: string;
  provider_name: string;
  name: string;
  headline: string;
  company: string;
  location: string;
  skills: string[];
  years_experience: number | null;
  education: string[];
  summary: string;
  profile_url: string;
  links: Record<string, string>;
  email: string;
  open_to_work: boolean | null;
  resume_available: boolean;
  avatar_url: string;
}

export interface ExternalSearchInput {
  /** Omit (or "") to search every enabled source at once and merge the results. */
  provider?: string;
  title?: string;
  skills?: string[];
  location?: string;
  min_years?: number;
  education?: string;
  keywords?: string;
  sort?: "" | "followers";
  open_to_work_only?: boolean;
  page_token?: string;
}

export interface ExternalSearchResult {
  provider: string;
  provider_name: string;
  results: ExternalCandidate[];
  next_page: string;
  total: number;
  /** True when the provider's rate limit cut the page short. */
  partial?: boolean;
}

export interface ExternalSource {
  key: string;
  name: string;
  ok: boolean;
  count: number;
  error: string;
  partial?: boolean;
  skipped?: boolean;
  note?: string;
}

/** One search merged across every enabled external source. */
export interface ExternalSearchMerged {
  results: ExternalCandidate[];
  sources: ExternalSource[];
  page: number;
  next_page: string;
}

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  /** Recruiters: their organisation workspace. */
  organization?: string;
  is_active: boolean;
  is_staff: boolean;
  role: "candidate" | "recruiter" | "admin";
  approved: boolean;
  date_joined: string;
  last_login: string | null;
  job_count: number;
  application_count: number;
  resume_count: number;
}

export interface AdminUserDetails {
  user: AdminUser;
  profile: {
    headline: string;
    location: string;
    phone: string;
    skills: string[];
    completion: number;
  } | null;
  jobs: Array<{
    id: number;
    title: string;
    status: string;
    applicants: number;
    created_at: string;
  }>;
  applications: Array<{
    id: number;
    job: string;
    company: string;
    status: string;
    created_at: string;
  }>;
  activity: ActivityLog[];
}

export interface JobReport {
  id: number;
  job: number;
  job_title: string;
  company: string;
  job_hidden: boolean;
  reporter_name: string;
  reason: string;
  status: "open" | "resolved" | "dismissed";
  created_at: string;
}

export interface ActivityLog {
  id: number;
  actor_name: string;
  action: string;
  description: string;
  target_type: string;
  target_id: string;
  created_at: string;
}

export interface ExternalSearchLog {
  id: number;
  user_name: string;
  provider: string;
  query: Record<string, unknown>;
  result_count: number;
  success: boolean;
  error: string;
  created_at: string;
}

export interface PlatformSettings {
  recruiter_approval_required: boolean;
  external_search_enabled: boolean;
  job_reports_enabled: boolean;
  eligibility_threshold: number;
  announcement: string;
}

export interface PlatformAnalytics {
  days: string[];
  series: {
    signups: number[];
    applications: number[];
    jobs: number[];
    external_searches: number[];
  };
  applications_by_status: Array<{ status: string; label: string; total: number }>;
  jobs_by_status: Array<{ status: string; label: string; total: number }>;
  top_job_skills: Array<{ skill: string; total: number }>;
  top_candidate_skills: Array<{ skill: string; total: number }>;
  external_by_provider: Array<{ provider: string; total: number }>;
  totals: Record<string, number>;
}

type Params = Record<string, string | number | boolean | undefined | null>;

function clean(params: Params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

const base = "/api/portal";

/** Download a file from an authenticated endpoint and save it with the server's filename. */
async function download(path: string, params: Params, fallback: string) {
  const response = await api.get<Blob>(path, { params: clean(params), responseType: "blob" });
  saveBlob(
    response.data,
    filenameFromDisposition(response.headers["content-disposition"], fallback),
  );
}

export const portalApi = {
  dashboard: async () => (await api.get<Dashboard>(`${base}/dashboard/`)).data,

  jobs: async (params: Params = {}) =>
    (await api.get<Page<JobPost>>(`${base}/jobs/`, { params: clean(params) })).data,
  job: async (id: number | string) => (await api.get<JobPost>(`${base}/jobs/${id}/`)).data,
  createJob: async (data: JobInput) => (await api.post<JobPost>(`${base}/jobs/`, data)).data,
  updateJob: async (id: number, data: JobInput) =>
    (await api.patch<JobPost>(`${base}/jobs/${id}/`, data)).data,
  deleteJob: async (id: number) => {
    await api.delete(`${base}/jobs/${id}/`);
  },
  apply: async (id: number, data: { resume_id?: number | null; cover_letter?: string }) =>
    (await api.post<Application>(`${base}/jobs/${id}/apply/`, data)).data,
  saveJob: async (id: number) => {
    await api.post(`${base}/jobs/${id}/save/`);
  },
  unsaveJob: async (id: number) => {
    await api.delete(`${base}/jobs/${id}/save/`);
  },
  reportJob: async (id: number, reason: string) =>
    (await api.post<{ detail: string }>(`${base}/jobs/${id}/report/`, { reason })).data,

  applications: async (params: Params = {}) =>
    (
      await api.get<
        Page<Application> & { stage_counts?: Partial<Record<ApplicationStatus, number>> }
      >(`${base}/applications/`, { params: clean(params) })
    ).data,
  application: async (id: number) =>
    (await api.get<Application>(`${base}/applications/${id}/`)).data,
  updateApplication: async (
    id: number,
    data: { status?: ApplicationStatus; recruiter_notes?: string; note?: string },
  ) => (await api.patch<Application>(`${base}/applications/${id}/`, data)).data,
  bulkUpdateApplications: async (ids: number[], status: ApplicationStatus) =>
    (
      await api.post<{ updated: number; skipped: number }>(`${base}/applications/bulk/`, {
        ids,
        status,
      })
    ).data,
  exportApplications: async (params: Params = {}) =>
    download(`${base}/applications/export/`, params, "applications.xlsx"),
  interviewCalendar: async (id: number) =>
    download(`${base}/interviews/${id}/calendar/`, {}, `interview-${id}.ics`),
  applicationResume: async (id: number) =>
    (await api.get<Blob>(`${base}/applications/${id}/resume/`, { responseType: "blob" })).data,

  interviews: async (params: Params = {}) =>
    (await api.get<Page<Interview>>(`${base}/interviews/`, { params: clean(params) })).data,
  scheduleInterview: async (data: {
    application: number;
    scheduled_at: string;
    duration_minutes: number;
    mode: Interview["mode"];
    location: string;
    notes: string;
  }) => (await api.post<Interview>(`${base}/interviews/`, data)).data,
  updateInterview: async (id: number, data: Partial<Interview>) =>
    (await api.patch<Interview>(`${base}/interviews/${id}/`, data)).data,

  profile: async () => (await api.get<CandidateProfile>(`${base}/me/profile/`)).data,
  saveProfile: async (data: Partial<CandidateProfile>) =>
    (await api.put<CandidateProfile>(`${base}/me/profile/`, data)).data,
  myResumes: async () =>
    (await api.get<{ results: MyResume[] }>(`${base}/me/resumes/`)).data.results,
  uploadResume: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return (
      await api.post<PortalResume>(`${base}/me/resumes/`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      })
    ).data;
  },
  deleteResume: async (id: number) => {
    await api.delete(`${base}/me/resumes/${id}/`);
  },
  resumeFile: async (id: number) =>
    (await api.get<Blob>(`${base}/me/resumes/${id}/`, { responseType: "blob" })).data,

  notifications: async (params: Params = {}) =>
    (
      await api.get<Page<Notification> & { unread: number; announcement: string }>(
        `${base}/notifications/`,
        {
          params: clean(params),
        },
      )
    ).data,
  markAllRead: async () => (await api.post<{ updated: number }>(`${base}/notifications/`)).data,
  markRead: async (id: number, isRead = true) =>
    (await api.patch<Notification>(`${base}/notifications/${id}/`, { is_read: isRead })).data,
  deleteNotification: async (id: number) => {
    await api.delete(`${base}/notifications/${id}/`);
  },

  externalProviders: async () =>
    (
      await api.get<{ enabled: boolean; providers: ExternalProvider[] }>(
        `${base}/external/providers/`,
      )
    ).data,
  externalSearch: async (data: ExternalSearchInput) =>
    (await api.post<ExternalSearchResult>(`${base}/external/search/`, data)).data,
  // Merged search across every enabled source (omit `provider`).
  externalSearchAll: async (data: Omit<ExternalSearchInput, "provider">) =>
    (await api.post<ExternalSearchMerged>(`${base}/external/search/`, data)).data,

  liveJobs: async (params: Params = {}) =>
    (await api.get<LiveJobResults>(`${base}/live-jobs/`, { params: clean(params) })).data,
  savedLiveJobs: async () =>
    (await api.get<{ results: LiveJob[] }>(`${base}/live-jobs/saved/`)).data,
  saveLiveJob: async (job: LiveJob) => {
    await api.post(`${base}/live-jobs/saved/`, job);
  },
  unsaveLiveJob: async (id: string) => {
    await api.delete(`${base}/live-jobs/saved/`, { params: { id } });
  },
  candidates: async (params: Params = {}) =>
    (await api.get<Page<DirectoryCandidate>>(`${base}/candidates/`, { params: clean(params) }))
      .data,
  candidate: async (id: number, job?: number | null) =>
    (
      await api.get<DirectoryCandidateDetail>(`${base}/candidates/${id}/`, {
        params: clean({ job }),
      })
    ).data,
  assessCandidate: async (id: number, job: number) =>
    (await api.post<CandidateAssessment>(`${base}/candidates/${id}/assess/`, { job })).data,

  applicationEmails: async (id: number) =>
    (await api.get<Conversation>(`${base}/applications/${id}/emails/`)).data,
  sendApplicationEmail: async (
    id: number,
    data: { kind: EmailKind; subject: string; body: string; set_status?: string },
  ) =>
    (
      await api.post<Conversation & { sent: CandidateEmail }>(
        `${base}/applications/${id}/emails/`,
        data,
      )
    ).data,
  replyToApplication: async (id: number, body: string) =>
    (await api.post<Conversation>(`${base}/applications/${id}/emails/`, { body })).data,
  logApplicationReply: async (id: number, data: { body: string; subject?: string }) =>
    (await api.post<Conversation>(`${base}/applications/${id}/emails/log/`, data)).data,
  poolEmails: async (resumeId: number) =>
    (await api.get<Conversation>(`${base}/pool/${resumeId}/emails/`)).data,
  sendPoolEmail: async (
    resumeId: number,
    data: { kind: EmailKind; subject: string; body: string } | { log_reply: true; body: string },
  ) => (await api.post<Conversation>(`${base}/pool/${resumeId}/emails/`, data)).data,
  emailTemplates: async (target: { application?: number; resume?: number }) =>
    (
      await api.get<{ templates: EmailTemplate[]; delivery: string }>(`${base}/email-templates/`, {
        params: clean(target),
      })
    ).data,
  decideSuggestion: async (emailId: number, accept: boolean) =>
    (await api.post<Conversation>(`${base}/emails/${emailId}/suggestion/`, { accept })).data,
  inbox: async () => (await api.get<{ results: CandidateEmail[] }>(`${base}/inbox/`)).data,
  organization: async () => (await api.get<OrganizationWorkspace>(`${base}/organization/`)).data,
  renameOrganization: async (name: string) =>
    (await api.patch<OrganizationWorkspace>(`${base}/organization/`, { name })).data,
  decideMember: async (userId: number, approve: boolean) =>
    (
      await api.post<OrganizationWorkspace>(`${base}/organization/members/${userId}/`, {
        approve,
      })
    ).data,

  adminUsers: async (params: Params = {}) =>
    (await api.get<Page<AdminUser>>(`${base}/admin/users/`, { params: clean(params) })).data,
  updateUser: async (
    id: number,
    data: { is_active?: boolean; approved?: boolean; role?: "candidate" | "recruiter" },
  ) => (await api.patch<AdminUser>(`${base}/admin/users/${id}/`, data)).data,
  deleteUser: async (id: number) => {
    await api.delete(`${base}/admin/users/${id}/`);
  },
  adminUserDetails: async (id: number) =>
    (await api.get<AdminUserDetails>(`${base}/admin/users/${id}/details/`)).data,
  exportUsers: async (params: Params = {}) =>
    download(`${base}/admin/users/export/`, params, "users.csv"),
  exportActivity: async (params: Params = {}) =>
    download(`${base}/admin/activity/export/`, params, "activity.csv"),
  reports: async (params: Params = {}) =>
    (await api.get<Page<JobReport>>(`${base}/admin/reports/`, { params: clean(params) })).data,
  updateReport: async (id: number, data: { status: JobReport["status"]; hide_job?: boolean }) =>
    (await api.patch<JobReport>(`${base}/admin/reports/${id}/`, data)).data,
  integrations: async () =>
    (await api.get<IntegrationsPayload>(`${base}/admin/integrations/`)).data,
  updateIntegrations: async (data: {
    enabled?: Record<string, boolean>;
    job_search_country?: string;
  }) => (await api.patch<IntegrationsPayload>(`${base}/admin/integrations/`, data)).data,
  testIntegration: async (key: string) =>
    (
      await api.post<{ ok: boolean; message: string; payload: IntegrationsPayload }>(
        `${base}/admin/integrations/${key}/test/`,
      )
    ).data,
  activity: async (params: Params = {}) =>
    (
      await api.get<Page<ActivityLog> & { actions: string[] }>(`${base}/admin/activity/`, {
        params: clean(params),
      })
    ).data,
  settings: async () =>
    (
      await api.get<{ settings: PlatformSettings; help: Record<string, string> }>(
        `${base}/admin/settings/`,
      )
    ).data,
  saveSettings: async (data: Partial<PlatformSettings>) =>
    (
      await api.put<{ settings: PlatformSettings; help: Record<string, string> }>(
        `${base}/admin/settings/`,
        data,
      )
    ).data,
  analytics: async (days = 30) =>
    (await api.get<PlatformAnalytics>(`${base}/admin/analytics/`, { params: { days } })).data,
};

export function formatSalary(job: Pick<JobPost, "salary_min" | "salary_max" | "salary_currency">) {
  const format = (value: number) =>
    new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
  const { salary_min: low, salary_max: high, salary_currency: currency } = job;
  if (low && high) return `${currency} ${format(low)} – ${format(high)}`;
  if (low) return `From ${currency} ${format(low)}`;
  if (high) return `Up to ${currency} ${format(high)}`;
  return "Salary not disclosed";
}

export function formatExperience(job: Pick<JobPost, "experience_min" | "experience_max">) {
  const { experience_min: low, experience_max: high } = job;
  if (high !== null && high !== undefined) return `${low}–${high} years`;
  return low ? `${low}+ years` : "Any experience";
}

export async function openUploadedInBuilder(id: number) {
  return (await api.post<{ resume_id: number }>(`/api/portal/me/resumes/${id}/`, {})).data;
}
