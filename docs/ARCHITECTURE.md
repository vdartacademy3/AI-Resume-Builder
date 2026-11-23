# Architecture

## Components

```mermaid
flowchart LR
  B[Browser: React and Vite] -- REST and token --> D[Django REST API]
  D --> DB[(SQLite)]
  D --> ML[Local scikit-learn model]
  D -. optional text generation .-> L[OpenAI-compatible provider or local Ollama]
```

- `src/` contains the React, TypeScript, and Vite single-page application. The typed Axios client in `src/lib/resumeApi.ts` calls the API.
- `backend/` configures Django, security, database, and URL routing.
- `accounts/` owns roles (`candidate`, `recruiter`; staff are admins), password reset and user management.
- `parsing/` is the single resume parser: `text.py` (PDF, DOCX, TXT extraction and validation), `sections.py`, `fields.py`, `skills.py`, `service.py` (profile and Builder mapping) and `scoring.py` (explainable job matching). The Builder importer and the recruiting module both use it.
- `recruiting/` owns the talent pool, screening runs, shortlist, notification email, analytics, candidate portal and assistant, plus integrations: SMTP (optional), live job search (`services/jobs.py`: one class per board for Himalayas, Remotive, Jobicy, Arbeitnow and optional Adzuna, fetched in parallel, normalised to one shape, de-duplicated, filtered and cached) and Google Drive import.
- `accounts/orgs.py` defines organisation workspaces: the company email domain decides a recruiter's `Organization`; free mailboxes are refused. `recruiting/services/scope.py` decides which talent-pool resumes, screenings and pool emails a user sees, and keeps each organisation's own pool status for candidates' self-uploaded resumes (`PoolStatus`). Portal views scope jobs, applications, interviews and emails by `job.organization`.
- `portal/` owns the three-portal workflow: job posts, applications (with match scores and status history), interviews, notifications, candidate profiles, role dashboards, the admin console (users, approvals, reports, settings, activity logs, analytics) external candidate search (`services/external.py`, one class per provider), the integrations dashboard (`services/integrations.py`: status cards with masked keys, on/off switches stored in the `disabled_integrations` platform setting, and live connection tests), live-job bookmarks and the recruiter candidate directory with job-fit ranking and AI assessment (`views/discovery.py`), Candidate Tracking (13 stages with dated history, `record_status()` in `views/applications.py`) and integrated email (`CandidateEmail`, `services/mailbox.py` for templates and sending, `services/email_analysis.py` for reply analysis with an AI model or keyword rules, `services/imap_replies.py` with the `fetch_candidate_replies` command). Every view checks the role on the server; candidates only see their own applications, recruiters only applications to their own posts, administrators everything.
- `resumes/` owns login and sign-up views, resume data, versions, shared template metadata, and document exports.
- `ai/` exposes resume analysis, import, provider-backed writing tools, and the optional local model.
- `shared/templates.json` and `shared/categories.json` are the shared sources of truth for template and category metadata.
- `samples/sample_resume.json` is fictional and intended only for examples and visual checks.

## Data flow and boundaries

Resume records are private to the authenticated account. The frontend stores the token in browser
`localStorage` and sends it in the `Authorization: Token ...` header. The API validates ownership
for resume operations. Dataset-backed analysis runs in the Django process; it does not require an
external provider. A generative-AI request sends only the selected content to the backend-configured
provider. Provider credentials remain server-side.

Uploaded resume files are stored under `MEDIA_ROOT` and are never served as static files; they are
returned only by authenticated, role-checked API views. Candidates see only their own resume.

Local development uses SQLite. Set `DJANGO_DB_NAME` to a persistent database path for the local
instance; tests and CI should use an isolated temporary database. The trained model and dataset
remain in ignored local paths (`ai/ml/artifacts/` and `data/`).

## Exports

The browser print flow produces the primary PDF from the exact resume preview. The server produces
editable DOCX that follows the preview layout, JSON, and TXT files; its PDF endpoint remains for API and cover-letter
use cases and reports unsupported scripts rather than rendering broken glyphs.
