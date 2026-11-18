# AI Resume Hub

A recruitment platform with three portals (Candidate, Recruiter and Admin) and a Resume Builder:
one React frontend, one Django backend, one database, one login with roles.

[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-blue.svg)](https://www.python.org/)
[![Node 20.19+](https://img.shields.io/badge/node-20.19%2B-green.svg)](https://nodejs.org/)

**Candidates** build resumes, keep several uploaded resumes, browse and apply for jobs that
recruiters publish, see how well they match, and track every application and interview.

**Recruiters** publish and manage job posts, review applicants ranked by an explainable match score,
shortlist, reject and schedule interviews, and source candidates two ways: an internal search of
every resume on the platform, and an external search of real candidates through authorised APIs.

**Administrators** manage candidates and recruiters (approve, activate, deactivate, delete),
moderate job posts and reports, monitor applications and API usage, read activity logs and change
platform settings.

![Twenty resume templates](docs/screenshots/templates.png)

![Resume editor preview](docs/screenshots/editor.png)

## Features

- **Three portals with their own sidebar and dashboard.** Every statistic is computed live from
  the database and links to the matching list.
- **Jobs and applications:** recruiters create, edit, publish, close and delete posts with salary,
  experience, qualifications, required skills and eligibility. Candidates search and filter
  (title, company, location, salary, experience, skills, type, work mode), read the full post, see
  their match, apply with a chosen resume and a cover note, withdraw while undecided, and report
  bad posts. Recruiters update statuses (under review, shortlisted, interview, offered, hired,
  rejected), keep private notes and schedule interviews; candidates are notified of every change.
- **Live jobs from job boards:** Browse Jobs has a second tab that combines live listings from
  Himalayas, Remotive, Jobicy, Arbeitnow and (with free keys) Adzuna into one list, with
  duplicates and expired listings removed. Search, filters (location, country, category,
  experience level, remote/hybrid/on site, employment type), relevance or newest-first sorting,
  pagination, bookmarks, a refresh button, a status chip per board and Apply now links to the
  board's own page. See [Live job search](#live-job-search).
- **Candidate profile:** personal and contact details, preferred role, availability, skills,
  education, work experience, links, a completion percentage, and a privacy switch that hides
  email and phone from recruiters.
- **Browse Candidates (recruiters):** an **Internal** tab with every registered job seeker (name,
  preferred role, availability, skills, experience, education, location, contact details unless
  hidden, latest resume and a full profile view) and an **External** tab with real public
  developer profiles from GitHub, with skills taken from their repositories and "hireable" shown
  as open to work. External results are live, labelled with their source and never stored or
  simulated. The token stays in the server environment.
- **Talent Pool:** every resume uploaded by candidates or recruiters, searchable by name, skills,
  education, experience, location and qualification, with the original file.
- **Admin portal:** user management with recruiter approval, job moderation and reports, an API
  Integrations page (one card per service with status, masked keys, settings, on/off switches,
  connection tests and set-up steps, plus the default job-search country), platform analytics,
  activity logs and settings (recruiter approval, external search, job reports, eligibility
  threshold, announcement banner).
- **Notifications** for applications, decisions, interviews and approvals, with an unread badge,
  also sent by email when SMTP is configured (sent in the background; a mail failure never blocks
  the action).
- **Recruiter pipeline board** per job (Applied → Under review → Shortlisted → Interview → Offered →
  Hired / Rejected): drag a card, or use its "Move to" menu with the keyboard. Bulk shortlist,
  reject or review from the applications list, and export applicants to Excel.
- **Interviews:** schedule, reschedule (never into the past, never double-booking the recruiter),
  complete or cancel, and download an `.ics` invite for any calendar app.
- **Saved jobs** for candidates, a status timeline per application and a profile checklist that
  jumps to each missing field. Job posts close automatically after their closing date.
- **Admin extras:** a detail drawer per user (profile, posts, applications, activity) and CSV
  export of users and the activity log.
- **Quick navigation:** press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on macOS) to
  jump to any page of your portal. Search filters on Browse Jobs and the applications sort order
  are remembered in your browser.
- Light and dark themes and an interactive landing page.
- Guided resume editor and live preview for school, college, and professional resumes.
- 20 professional templates, saved resumes, and version history.
- Vector, selectable-text PDF through the browser print dialog; editable DOCX, JSON, and TXT
  downloads.
- PDF and DOCX import into the editor. A built-in rule-based parser always works; a configured AI
  model refines the result when available.
- **Talent pool:** single or bulk upload of PDF, DOCX, TXT, ZIP and CSV, Google Drive folder import,
  file validation (type, size, empty, corrupt, password-protected and scanned PDFs), duplicate
  detection and per-resume review with the original file.
- **Screening:** TF-IDF similarity plus skills, experience, project and location scoring with a
  per-candidate explanation, shortlist by score range or by hand, Excel export and candidate emails.
- **Analytics dashboard:** interactive charts (scores, skills, qualifications, experience,
  locations, uploads) with filters and an accessible table view of every chart.
- **Candidate portal (Job Match):** upload a resume, see your application status, compare against a
  job description, search live jobs from free job APIs and open your parsed resume in the Builder.
- **Recruitment assistant:** FAQ answers with TF-IDF retrieval, application status lookup and an
  optional LLM that only rewrites FAQ content.
- Roles (`candidate`, `recruiter`, `admin`), password reset by email, and an admin user-role manager.
- Dataset-powered AI Studio for resume-strength feedback, role matches, skills, and job-description
  comparison.
- Optional provider-backed writing tools, including summaries, bullet rewrites, tailoring, and
  cover letters.

## Architecture

```mermaid
flowchart LR
  B[Browser: React and Vite] -- REST and token --> D[Django REST API]
  D --> DB[(SQLite)]
  D --> P[parsing: shared resume parser]
  D --> ML[Local scikit-learn model]
  D -. optional .-> M[SMTP, GitHub, free job APIs, Google Drive]
  D -. optional .-> L[OpenAI-compatible provider or local Ollama]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for boundaries and data flow.

## Requirements

- Python 3.11 or newer.
- Node.js 20.19+ and npm (Vite 7 requirement).
- No separate database server is needed (SQLite). The spaCy English model is installed from
  `requirements.txt`; if it is missing the parser falls back to heuristics.
- Windows, macOS, or Linux.

## First run (step by step)

1. Install Python 3.11+ and Node.js 20.19+.
2. In the project folder, create the environment and install everything:

   ```powershell
   py -3 -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   npm install
   copy .env.example .env    # then review .env
   ```

3. Create the database and your administrator account:

   ```powershell
   .\.venv\Scripts\python.exe manage.py migrate
   .\.venv\Scripts\python.exe manage.py createsuperuser
   ```

4. Start both servers with `.\start-dev.bat` and open <http://127.0.0.1:8080>.
5. Sign in as the administrator. You land on the Admin Portal dashboard. Then:
   - **Platform Settings:** choose whether new recruiters need approval and set an announcement.
   - **API Integrations:** check which optional services are configured (email, AI model, external
     candidate search, job search, OCR).
   - **Manage Recruiters:** approve or promote your first recruiter.
6. Optional: add `EMAIL_*` settings for real emails, `GITHUB_TOKEN` for external
   candidate search, and an `LLM_*` model for the AI writing tools. Restart Django after editing
   `.env`.
7. Optional, for scheduled tidy-up: run `manage.py close_expired_jobs` daily (posts also close
   automatically whenever jobs are listed).

## Quick start

### Windows


```powershell
git clone https://github.com/your-username/AIResumeHub.git AIResumeHub
cd AIResumeHub
.\start-dev.bat
```

The launcher creates `.env` from `.env.example` only when needed, creates the virtual environment,
installs dependencies when their lock files change, migrates the local database, then opens the
backend and frontend in separate terminal windows. Review `.env`; keep the example secret only for
local development. Open <http://127.0.0.1:8080>.

### macOS and Linux

```bash
git clone https://github.com/your-username/AIResumeHub.git AIResumeHub
cd AIResumeHub
chmod +x scripts/dev.sh && ./scripts/dev.sh
```

The script performs the same setup, then runs Django and Vite in the current terminal. Press
Ctrl+C to stop both servers.

### Manual two-terminal setup

If you prefer separate shells, create a virtual environment and install dependencies first:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm ci
.\.venv\Scripts\python.exe manage.py migrate
```

Run `.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000` in one terminal and
`npm run dev` in another. On macOS/Linux, activate `.venv`, use `python` instead, and run
`cp .env.example .env`.

## Configuration

Copy `.env.example` to `.env` for local development. Blank LLM values disable provider-backed
writing tools; the local dataset model works independently.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | `generate-a-random-secret-key` | Django signing key; replace with a unique secret for deployment. |
| `DJANGO_DEBUG` | `True` in example; `False` in code | Local debug mode; must be false in deployment. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated Django hosts. |
| `DJANGO_DB_NAME` | `db.sqlite3` in example | SQLite database path. |
| `CORS_ALLOWED_ORIGINS` | `http://127.0.0.1:8080,http://localhost:8080` | Browser origins allowed to call the API. |
| `TOKEN_TTL_DAYS` | `14` | Authentication token lifetime in days. |
| `LLM_PROVIDER` | blank | `openai`, `openai-compatible`, or the supported local provider. |
| `LLM_API_KEY` | blank | Provider credential; backend only. |
| `LLM_MODEL` | blank | Provider model name. |
| `LLM_BASE_URL` | blank | Optional base URL for compatible providers. |
| `LLM_TEMPERATURE` | provider default | Optional generation temperature. |
| `LLM_MAX_TOKENS` | `2048` | Maximum provider output tokens. |
| `VITE_API_URL` | `http://127.0.0.1:8000/api` | Frontend API base URL. |
| `FRONTEND_URL` | `http://127.0.0.1:8080` | Used in password-reset links. |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `EMAIL_USE_SSL`, `DEFAULT_FROM_EMAIL`, `EMAIL_FROM_NAME` | blank | SMTP for candidate emails and password reset. Blank disables email with a clear error. |
| `EMAIL_BACKEND` | blank | Set `console` to print emails to the server terminal (development only). |
| `RECRUITING_ORG_NAME` | `Our recruitment team` | Signature in candidate emails. |
| `RECRUITER_EMAIL_DOMAINS` | blank | Blank lets anyone sign up as a recruiter with any email. Set comma-separated domains to restrict recruiter sign-up to them. |
| `RESUME_OCR_ENABLED` | `True` | Read scanned PDFs with built-in OCR. |
| `RESUME_MAX_UPLOAD_MB`, `RESUME_MAX_FILES_PER_UPLOAD` | `5`, `50` | Upload limits. |
| `GOOGLE_DRIVE_IMPORT_ENABLED` | `True` | Enable the public Google Drive importer. |
| `JOB_SEARCH_COUNTRY` | `India` | Default country for live job search. An administrator can override it in Admin Portal > API Integrations. Blank means worldwide. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | blank | Optional fifth job source with on-site jobs per country. Free keys from <https://developer.adzuna.com/>. |
| `MEDIA_ROOT` | `media/` | Where uploaded resume files are stored (git-ignored, served only through the API). |
| `SECURE_SSL_REDIRECT` | enabled when debug is false | Force HTTPS in production. |
| `SECURE_HSTS_SECONDS` | `31536000` in production | HTTP Strict Transport Security lifetime. |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS` | enabled in production | Include subdomains in HSTS. |
| `SESSION_COOKIE_SECURE` | enabled in production | Send session cookies only over HTTPS. |
| `CSRF_COOKIE_SECURE` | enabled in production | Send CSRF cookies only over HTTPS. |
| `SECURE_CONTENT_TYPE_NOSNIFF` | `True` | Add the content-type nosniff protection. |
| `X_FRAME_OPTIONS` | `DENY` | Prevent framing by other sites. |

Production security settings are overridable for deployment-specific infrastructure. Use a valid
HTTPS origin and never commit `.env`.

## AI features and privacy

| Feature | System | API key |
| --- | --- | --- |
| Resume strength and career-category matches | Local scikit-learn model | No, if trained artifacts exist. |
| Job-description comparison | Local scikit-learn model | No, if trained artifacts exist. |
| Skills suggestions | Local dataset statistics, with provider fallback | Usually no. |
| Resume import/parsing and writing suggestions | Configured generative provider | Yes. |
| Tailoring, cover letters, grammar, interview questions, LinkedIn headline | Configured generative provider | Yes. |

Dataset analysis runs on the Django backend. When a generative tool is used, the submitted content
is sent by the backend to the configured provider. Review its privacy and retention terms. AI output
may be inaccurate; verify every claim and never accept invented qualifications. See
[docs/AI.md](docs/AI.md) and [SECURITY.md](SECURITY.md).

Training is optional. Put an appropriately licensed CSV with `Resume_str` and `Category` columns at
`data/Resume.csv`, then run:

```powershell
.\.venv\Scripts\python.exe manage.py train_model
```

Training data and generated files under `ai/ml/artifacts/` are local and gitignored.

## Templates

| Template | Layout | Font |
| --- | --- | --- |
| Executive | Classic | Serif |
| Corporate | Classic | Sans |
| Professional | Modern | Sans |
| Heritage | Modern | Serif |
| Navy Sidebar | Sidebar | Sans |
| Charcoal Sidebar | Sidebar | Serif |
| Slate Aside | Sidebar | Sans |
| Refined Aside | Sidebar | Serif |
| Banner | Header band | Sans |
| Banner Serif | Header band | Serif |
| Split | Two column | Sans |
| Split Serif | Two column | Serif |
| Compact | Space saving | Sans |
| Compact Serif | Space saving | Serif |
| Timeline | Structured | Sans |
| Timeline Serif | Structured | Serif |
| ATS Plain | ATS friendly | Sans |
| ATS Classic | ATS friendly | Serif |
| Framed | Formal | Sans |
| Framed Serif | Formal | Serif |

Templates use the restrained palette in `shared/templates.json`. To add a template, update that
catalog; add layout CSS only when introducing a new layout.

## Roles and access

| Role | How to get it | Access |
| --- | --- | --- |
| Candidate | Default on sign-up | Candidate Portal: dashboard, Browse Jobs, My Applications, My Profile, Resume Builder, My Resumes, Job Match, AI Studio, notifications, settings |
| Recruiter | Choose Recruiter on sign-up (any email, unless `RECRUITER_EMAIL_DOMAINS` restricts it), or an admin promotes the user. When **Require approval for new recruiters** is on, an admin must approve them first | Recruiter Portal: dashboard, Post a Job, Manage Jobs, Applications, Pipeline, Browse Candidates (internal and external), Talent Pool, Shortlisted, Interviews, Screening, Talent Analytics, Resume Builder |
| Admin | Django `is_staff` (`python manage.py createsuperuser`) | Admin Portal plus every recruiter tool |

Create the first administrator with `python manage.py createsuperuser`, sign in and open
**Manage Recruiters** or **Manage Candidates** from the sidebar. Signed-in users land on their
portal's dashboard; the Resume Builder is at `/resume-builder`.

## Live job search

Job seekers see live openings under **Browse Jobs > From job boards**. Each board is fetched in
parallel and cached for 10 minutes (the Refresh button fetches again); one board failing never
stops the others, and each shows its own status.

| Board | Key | Country filtering |
| --- | --- | --- |
| [Himalayas](https://himalayas.app/jobs/api) | none | Yes, through the API (remote jobs open to that country). Also gives salary, seniority and expiry dates. |
| [Remotive](https://remotive.com/api/remote-jobs) | none | No API filter. Listings are matched against the country and its region (for example India is in APAC); "Worldwide" listings are kept. |
| [Jobicy](https://jobicy.com/jobs-rss-feed) | none | No API filter. Same handling as Remotive: a listing is kept when its region (for example APAC, EMEA) covers the country, or it is open anywhere. |
| [Arbeitnow](https://www.arbeitnow.com/api/job-board-api) | none | Germany only, so it is used when the country is Germany or blank and skipped otherwise. |
| [Adzuna](https://developer.adzuna.com/) | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` (optional) | Yes, for the countries Adzuna covers (India, US, UK and others). The only source of on-site jobs in India. |

Limitations: the four keyless boards list mostly remote roles, so on-site jobs in a given city
need Adzuna. LinkedIn, Naukri, Indeed and Google Jobs have no public job-search API; the page
links to a ready-made search on each instead. Listings past their expiry date are hidden, and the
same job on two boards is shown once. Administrators can turn any board off and set the default
country in **Admin Portal > API Integrations**.

## External candidate search

Recruiters find it under **Browse Candidates > External**. The main source is **GitHub**, which
is free. Searches return real public developer profiles,
filtered by job title or keywords, skills (programming languages become `language:` filters),
location and years on GitHub. For each person the app also reads their own repositories, so the
skills shown come from what they actually build (languages and topics; forks are ignored).
Recruiters can sort by best match or by followers, and can show only people who marked
themselves **hireable** (open to work). Every result is labelled with its source and links to the
profile; nothing is stored on the platform.

Create a GitHub token so searches are not limited to a few per hour:

1. Open <https://github.com/settings/personal-access-tokens> and choose **Generate new token**.
2. Give it a name, choose **Public repositories (read-only)** and leave every permission at
   **No access**.
3. Put it in `.env` as `GITHUB_TOKEN=github_pat_...` and restart Django. With a token GitHub allows
   5,000 requests an hour; each search uses about 41 (1 search plus a profile and a repository
   list for each of 20 people), so roughly 120 searches an hour.

| Provider | Variable | Status |
| --- | --- | --- |
| [GitHub](https://docs.github.com/en/rest/search/search#search-users) | `GITHUB_TOKEN` | Main source. Works without a token at a very low rate limit. `GITHUB_SEARCH_ENABLED=False` removes it; an administrator can also switch it off in API Integrations. |

Candidate databases with real resumes (for example LinkedIn's recruiter APIs) are paid or
partner-only, so GitHub is the source used here. Another
provider can be added as a class in `portal/services/external.py` with a `search()` method that
returns the same fields. Contact external candidates in line with each provider's terms and privacy
rules.

## Recruiting module notes

- Parsing is rule-based (`parsing/`) and deterministic: section detection, a skills vocabulary with
  aliases, regex field extraction and spaCy name detection. Results are estimates; recruiters can
  open the original file next to the extracted details. Scanned (image-only) PDFs are read with built-in
  OCR (RapidOCR, first four pages, a few seconds per page; accuracy depends on scan quality).
  Set `RESUME_OCR_ENABLED=False` to reject them instead.
- Match scores are explained part by part. Components the job description does not specify (for
  example a location) are left out and the remaining weights are renormalised.
- Email, live job search, Google Drive import and the AI model are optional. Each reports a clear
  "not configured" or "unavailable" message and never fabricates output.
- Bulk-load a folder from the command line: `python manage.py import_resumes path/to/folder --source "Campus drive"`.

## Exports

- **PDF:** use the browser print dialog and choose **Save as PDF**. This creates a vector,
  selectable-text PDF from the preview.
- **DOCX:** editable Word document that follows the selected template layout and colour, like the preview.
- **JSON and TXT:** server-generated formats for portability and plain-text use.

## Project structure

```text
backend/              Django settings, security, and routes
accounts/             Roles, password reset, admin user management
resumes/              Resume data, versions, login/sign-up views, and exports
parsing/              Shared resume parser (text extraction, sections, fields, skills, scoring)
recruiting/           Talent pool, screening, shortlist, email, analytics, candidate portal, assistant
portal/               Jobs, applications, interviews, notifications, profiles, dashboards, admin, external search
ai/                   AI endpoints, local ML, and provider integration
shared/               Shared template and category catalogs
src/                  React routes, editor, templates, and API client
docs/                 Architecture, API, AI, and screenshots
samples/              Fictional sample resume
scripts/              Cross-platform development and screenshot scripts
.github/              CI, Dependabot, and contribution templates
```

## Testing and CI

```powershell
npm run check
$env:DJANGO_DEBUG = "True"
$env:DJANGO_SECRET_KEY = "local-test-key"
$env:DJANGO_DB_NAME = "$env:TEMP\resume-builder-tests.sqlite3"
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py test parsing accounts resumes ai recruiting portal
.\.venv\Scripts\python.exe -m ruff check .
```

GitHub Actions runs the frontend checks and backend checks on Python 3.11 and 3.12. More API
details are in [docs/API.md](docs/API.md).

### Browser end-to-end test

`scripts/e2e-portals.mjs` drives the whole workflow in a real browser: a candidate signs up,
completes the profile, uploads a resume, saves and applies for a job; the recruiter shortlists,
moves the candidate on the pipeline and schedules an interview; the candidate tracks it and
downloads the invite; the admin checks the dashboard, settings, exports and logs. It also opens
every sidebar page for each role and checks phone width.

It writes to the database, so back up `db.sqlite3` and `media/` first and restore them afterwards.

```powershell
.\.venv\Scripts\python.exe manage.py create_e2e_users
.\start-dev.bat
node scripts/e2e-portals.mjs "$env:TEMP\e2e" path\to\resume.docx
```

## Troubleshooting

- **The page is blank or Vite does not respond:** check the terminal for errors; the watcher
  excludes `.venv/`, `data/`, model artifacts, build output, and generated router files.
- **Import or screening reports “scanned image”:** the OCR could not read the file; upload a
  clearer, higher-resolution scan, a text PDF or a DOCX.
- **“Email is not configured”:** set the `EMAIL_*` variables (or `EMAIL_BACKEND=console` to test) and
  restart Django.
- **Names are not detected:** confirm `en_core_web_sm` is installed
  (`python -c "import spacy; spacy.load('en_core_web_sm')"`).
- **“AI not configured”:** configure the backend provider, key, and model, then restart Django.
- **Local model unavailable:** add the training CSV and run `train_model`; otherwise local
  analysis features will report that the model is unavailable.
- **Saved-resume session error:** sign in again and confirm that the Django API is running.
- **Print preview shows two pages:** select A4 paper, disable browser headers/footers, and use
  the print preview to confirm page breaks before saving.
- **Recruiter sees "Waiting for approval":** an administrator approves the account in
  **Manage Recruiters**, or turns off **Require approval for new recruiters**.
- **"This overlaps another interview":** the recruiter already has an interview at that time; pick
  another slot.
- **External search says "Not configured" or "rate limit":** set `GITHUB_TOKEN` in
  `.env` and restart Django (see External candidate search).
- **Port 8000 or 8080 is occupied:** stop the process already using it or adjust local server
  configuration.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for tests and pull-request guidance. Report vulnerabilities
privately as described in [SECURITY.md](SECURITY.md).

## License

Copyright (c) 2026 VDart.
