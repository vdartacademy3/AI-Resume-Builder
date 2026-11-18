# API reference

The API is rooted at `/api/`. JSON requests use `Content-Type: application/json`. Authenticated
requests use `Authorization: Token <token>`. Resume and AI data endpoints require authentication
unless otherwise noted. Rate limits and validation errors are returned as standard DRF responses.

## Accounts

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/signup/` | Create an account and obtain a token. |
| POST | `/api/auth/login/` | Authenticate and obtain a token. |
| GET | `/api/auth/me/` | Return the authenticated account. |
| POST | `/api/auth/logout/` | Revoke the current token. |
| PUT | `/api/auth/account/` | Update account credentials. |
| POST | `/api/auth/password-reset/` | Email a reset link (same response for unknown emails; 503 if email is not configured). |
| POST | `/api/auth/password-reset/confirm/` | Set a new password with `uid` and `token`. |
| GET | `/api/auth/users/` | Admin: list users (`?search=`). |
| PATCH | `/api/auth/users/{id}/` | Admin: set `role` to `candidate` or `recruiter`. |

Sign-up accepts `role` (`candidate` default, or `recruiter` for approved email domains). Auth
responses and `/api/auth/me/` include `role` (`candidate`, `recruiter` or `admin`).

## Resumes

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/api/resumes/` | List owned resumes or create one. |
| GET, PUT, PATCH, DELETE | `/api/resumes/{id}/` | Read, update, or delete an owned resume. |
| GET | `/api/resumes/{id}/export_docx/` | Export an editable DOCX. |
| GET | `/api/resumes/{id}/export_pdf/` | Export a backend PDF for supported text. |
| GET | `/api/resumes/{id}/export_json/` | Export JSON. |
| GET | `/api/resumes/{id}/export_txt/` | Export plain text. |
| POST | `/api/resume/detect-type/` | Detect a suggested user type; rate-limited. |

Resume writes validate user type, category, links, accent color, and ownership-sensitive fields.
See the serializers and regression tests in `resumes/` for the precise request shape.

## AI

AI endpoints are rooted at `/api/ai/`: `parse-resume/`, `summary/`, `improve-bullets/`,
`ats-score/`, `job-role-match/`, `resume-strength/`, `tailor-to-job/`, `cover-letter/`,
`cover-letter/export/{extension}/`, `skills-suggest/`, `grammar-check/`,
`interview-questions/`, `linkedin-headline/`, `model-info/`, and `model-status/`.

Local analysis endpoints use the trained dataset model when available. Text-generation endpoints
require an enabled provider and are separately rate-limited. Never include API keys in browser
requests or issue reports.

## Recruiting

Rooted at `/api/recruiting/`. Recruiter endpoints return 403 for other roles.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `status/` | Which optional integrations are configured. |
| GET | `resumes/` | Talent pool (`search`, `status`, `qualification`, `skill`, `source`, `ordering`, `page`). |
| POST | `resumes/upload/` | Multipart `files` (PDF, DOCX, TXT, ZIP, CSV) and `source`; per-file results. |
| POST | `resumes/import-drive/` | Import a public Google Drive file or folder link. |
| GET | `resumes/export/` | Excel export of the filtered pool. |
| GET, PATCH, DELETE | `resumes/{id}/` | Detail, change status, delete. |
| GET | `resumes/{id}/file/` | The original uploaded file. |
| POST | `resumes/{id}/to-builder/` | Create a Builder resume from the parsed details. |
| GET, POST | `screenings/` | List runs, or rank the pool against a job description. |
| GET, DELETE | `screenings/{id}/` | Ranked results with score breakdowns. |
| POST | `screenings/{id}/shortlist/` | `top_n` with optional score range, or `result_ids` with `shortlisted`. |
| GET | `screenings/{id}/export/` | Excel (`scope` is `all`, `shortlisted` or `selected`). |
| GET, POST | `emails/templates/`, `emails/send/` | Candidate notification emails. |
| GET | `analytics/` | Dashboard aggregates with filters. |
| GET, POST, DELETE | `me/resume/` | Candidate: own resume. Also `me/resume/file/`, `me/resume/to-builder/`. |
| POST | `me/match/`, `me/jobs/` | Candidate: match a job description; search live jobs. |
| GET, POST | `assistant/` | FAQ assistant for any signed-in user. |

## Portal

Rooted at `/api/portal/`. All endpoints need a signed-in user; the role rules are noted.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `dashboard/` | Live statistics for the caller's role (candidate, recruiter or admin) and the announcement. |
| GET, POST | `jobs/` | Open jobs for candidates (`search`, `company`, `location`, `skill`, `employment_type`, `work_mode`, `min_salary`, `max_experience`, `ordering`, `page`). `scope=mine` lists a recruiter's posts, `scope=all` every post (admin). POST creates a post (approved recruiters). |
| GET, PATCH, DELETE | `jobs/{id}/` | Details (with the candidate's match), edit, change `status` (`draft`, `open`, `closed`), `hidden_by_admin` (admin), delete. |
| POST | `jobs/{id}/apply/` | Candidate applies with `resume_id` (optional) and `cover_letter`. 409 if already applied. |
| POST | `jobs/{id}/report/` | Report a post with a `reason`. |
| POST, DELETE | `jobs/{id}/save/` | Candidate saves or unsaves a job. List saved jobs with `jobs/?saved=1`. |
| GET | `applications/` | Own (candidate), to own posts (recruiter) or all (admin). Filters `job`, `status` (comma list), `eligible`, `search`, `ordering`. |
| GET, PATCH | `applications/{id}/` | Details. Recruiters set `status` and `recruiter_notes`; candidates may only set `status=withdrawn`. |
| GET | `applications/{id}/resume/` | The resume file sent with the application. |
| POST | `applications/bulk/` | Recruiter sets `status` on up to 200 `ids` at once (candidates are notified). |
| GET | `applications/export/` | Excel of the applications visible to the recruiter (same filters as the list). |
| GET, POST | `interviews/` | List (`when=upcoming|past`); POST schedules one for an `application`. |
| PATCH | `interviews/{id}/` | Reschedule (future only, no clash with the recruiter's other interviews), complete or cancel. |
| GET | `interviews/{id}/calendar/` | `.ics` invite for the candidate or recruiter. |
| GET, PUT | `me/profile/` | Candidate profile with `completion` and `missing`. |
| GET, POST | `me/resumes/` | Candidate's uploaded resumes (up to 10); POST uploads one. |
| GET, POST, DELETE | `me/resumes/{id}/` | File, copy into the Resume Builder, delete. |
| GET, POST | `notifications/` | List with `unread` count; POST marks all read. |
| PATCH, DELETE | `notifications/{id}/` | Mark read or delete one. |
| GET | `live-jobs/` | Live listings from every enabled job board: `q`, `location`, `country` (a name, or `any` for worldwide; default from the admin setting or `JOB_SEARCH_COUNTRY`), `category`, `level`, `work_mode`, `employment_type`, `sort` (`relevance` or `newest`), `page`, `page_size` (max 50), `refresh=1` (bypasses the 10-minute cache; rate-limited). Returns `results`, `count`, `sources` (status per board), `facets` and `countries`. 502 only when every board fails. |
| GET, POST, DELETE | `live-jobs/saved/` | Candidate's bookmarked live listings. POST takes the listing (`id`, `url` and display fields); DELETE takes `?id=`. |
| GET | `candidates/` | Recruiters and admins: registered candidates (`search`, `skill`, `location`, `availability`, `min_experience`, `page`). Email and phone are blank when the candidate hid them. |
| GET | `candidates/{id}/` | Full profile, resumes and the candidate's applications to the caller's own jobs (all jobs for admins). |
| GET | `external/providers/` | External sources, whether each is configured and `enabled` (never the key). |
| POST | `external/search/` | `provider`, `title`, `skills`, `location`, `min_years`, `education`, `keywords`, `sort`, `open_to_work_only`, `page_token`. 403 when an administrator turned the source off, 503 when not configured, 429 on rate limits. |
| GET | `admin/users/` | `role`, `status` (`active`, `inactive`, `pending`), `search`. |
| PATCH, DELETE | `admin/users/{id}/` | `is_active`, `approved`, `role`; delete. |
| GET | `admin/users/{id}/details/` | Profile, job posts, applications and recent activity of one user. |
| GET | `admin/users/export/` | CSV of users (same filters as the list). |
| GET | `admin/activity/export/` | CSV of the activity log (`action`, `search`). |
| GET, PATCH | `admin/reports/`, `admin/reports/{id}/` | Job reports; resolve or dismiss, optionally `hide_job`. |
| GET, PATCH | `admin/integrations/` | One card per integration (`status`: `connected`, `configured`, `not_configured`, `optional` or `disabled`; required and optional keys as set/masked, never the value; settings; instructions), the job-search country and recent external searches. PATCH takes `enabled` (`{"remotive": false}`) and/or `job_search_country` (a listed country, or blank for `.env`). |
| POST | `admin/integrations/{key}/test/` | Live connection test for GitHub, a job board or SMTP. Returns `ok`, `message` and the refreshed cards. |
| GET | `admin/activity/` | Activity log (`action`, `search`). |
| GET, PUT | `admin/settings/` | Platform settings. |
| GET | `admin/analytics/` | Platform analytics for `days` (7 to 180). |

`PUT /api/auth/account/` also accepts `email`; changing the email or password requires
`current_password`.

Write endpoints (posting, applying, reporting, saving, scheduling, bulk updates) are rate-limited
with the `portal_write` scope (120 per hour per user). Status changes, interviews, new
applications and recruiter approvals create an in-app notification and, when SMTP is configured,
an email sent in the background.
