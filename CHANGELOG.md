# Changelog

Notable changes are documented here. This project follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and semantic versioning.

## [Unreleased]

### Added

- Recruiter pipeline board with drag and drop and a keyboard alternative; bulk status changes; Excel export of applicants.
- Interview rescheduling with double-booking protection, `.ics` calendar invites, and email notifications for applications, decisions, interviews and approvals (when SMTP is set).
- Saved jobs, application timelines, a clickable profile checklist, automatic closing of expired posts (`close_expired_jobs`).
- Admin user detail drawer and CSV exports of users and the activity log; a Ctrl+K command palette; a branded 404 page; remembered filters.
- `scripts/e2e-portals.mjs` browser test and `create_e2e_users` command.
- Organisation workspaces: recruiters register and sign in with their company email and share their domain's private workspace (jobs, applications, talent pool, screenings, emails, tracking); free mailboxes are refused; My Organisation page; organisation shown to admins.
- Candidate Tracking for recruiters and My Progress for candidates: 13 recruitment stages, progress tracker, dated history with who and notes, stage counts and filters; both sides see the same progress.
- Integrated email: templates, sending from the platform (in-portal delivery when SMTP is not set), conversation history per candidate, candidate replies in the portal, logged replies and an optional IMAP import (`fetch_candidate_replies`); replies analysed by an AI model or keyword rules, with stage suggestions a recruiter must approve.
- Candidate search for non-technical roles: HR, marketing, sales, finance and operations skills; certifications and job preferences on profiles; filters by qualification, certification, preference and technical vs non-technical; ranking against a job and an AI fit assessment. GitHub stays an optional source for technical roles.
- Three more external candidate sources besides GitHub: GitLab and Stack Overflow (software roles) and ORCID, which covers every field (civil, mechanical and other engineers, scientists, academics) so external search is no longer software-only. All are keyless except GitLab (free read-only token), and all are toggleable and testable in Admin > API Integrations.
- Candidate job status (Open to work, Open to offers, Not looking, Hired) on the profile, shown to recruiters with an Available filter; hired and not-looking candidates rank last; hiring a candidate sets it to Hired.
- Landing page with separate entry points, registration and log-in for recruiters and candidates.
- Browse Jobs > From job boards: one live listing from Himalayas, Remotive, Jobicy, Arbeitnow and optional Adzuna, with de-duplication, expired listings hidden, country handling per board, filters, relevance or newest sorting, pagination, bookmarks, refresh, a 10-minute cache and a status chip per board.
- Browse Candidates for recruiters with an Internal tab (registered candidates with preferred role, availability, skills, experience, education, resume and contact privacy) and an External tab (GitHub). The old `/external-search` address redirects there.
- Candidate profile fields: preferred role and availability.
- Admin API Integrations redesigned as cards with status, masked keys, settings, on/off switches, connection tests and set-up steps; the default job-search country can be changed there.

### Changed

- "Job seeker" is now "Candidate" everywhere. Application stages `interview` and `offered` became `interview_scheduled` and `offer_sent` (existing data migrated).

### Fixed

- Joining an existing company workspace now needs a colleague's (or an administrator's) approval, so typing someone else's company address no longer gives access to their data.
- Recruiters with a personal email lose recruiter access everywhere, not only at sign-in (old tokens no longer work).
- A rejected account update no longer moves a recruiter into another organisation.
- Replies on jobs posted by an administrator notified every user; talent-pool replies could be filed under another organisation.
- Candidates could see counters taken from the recruiter-only reply analysis.
- Talent-pool and screening exports showed another organisation's status and the contact details of candidates who hid them.
- An out-of-date reply suggestion could move a candidate backwards; it is now refused.
- Withdrawals reach every recruiter of the organisation; interview clashes are checked against the scheduling recruiter's calendar.
- Screening and shortlisting large pools no longer run thousands of queries.
- The candidate dashboard's Shortlisted card used old stage names; small badge text now meets contrast requirements.
- Rescheduling could move an interview into the past; recruiters could be double-booked.
- A recruiter's job edit was partly saved when it also tried to hide the post.
- Expired posts still counted as open in recruiter views.
- Token sign-ins never recorded the last sign-in time.
- The signed-in top bar overflowed on phones; write endpoints had no rate limit.

- **Three portals.** Candidate, Recruiter and Admin portals, each with its own sidebar and a live dashboard. The Resume Builder moved to its own page (`/resume-builder`).
- Job posts with publish, close and delete; candidate job search, applications with a chosen resume, withdrawal and reports; status history, private recruiter notes, interview scheduling and in-app notifications.
- Candidate profile with completion percentage and a contact-privacy switch; several uploaded resumes per candidate.
- External candidate search through GitHub (live, labelled by source, skills from repositories, token server-side only), and more internal search filters (location, education, experience, origin).
- Admin console: candidate and recruiter management with optional recruiter approval, activation and deactivation, job moderation and reports, API integration status, platform analytics, activity logs and platform settings with an announcement banner.
- Changing the account email or password now requires the current password.
- **AI Resume Hub**: the Resume Builder and the Resume Parsing recruiter app merged into one Django + React application with one login and roles (candidate, recruiter, admin).
- Recruiter workspace: talent pool with bulk upload (PDF, DOCX, TXT, ZIP, CSV, Drive), explainable screening, shortlist, Excel export, candidate emails, analytics and an assistant.
- Candidate portal: upload a resume, see application status, match against a job, search live jobs (free, keyless Himalayas, Remotive, Jobicy and Arbeitnow APIs) with Naukri, LinkedIn, Indeed and Google Jobs links.
- Optional OCR for scanned PDFs (RapidOCR); local Ollama support through the OpenAI-compatible LLM settings.
- Redesigned landing page: an illustrated brand-blue hero (the logo flies like a rocket, floating product cards follow the pointer, click the arrow to launch it), Poppins headings, pill buttons, and a "Resume Arrow" mini-game. One job-seeker / hiring toggle switches the hero, the game, the features and how-it-works.
- Sign in with username or email; recruiter sign-up is open unless `RECRUITER_EMAIL_DOMAINS` restricts it.
- Multiple accounts on one browser: "Add another account" keeps you signed in, the account menu switches between saved accounts without a password, and you can log out of one account or all of them.
- Light/dark theme toggle (saved in the browser, follows the system setting on first visit).
- Sticky navigation with section links, mobile menu and scroll-aware background; new footer.
- Rotating hero headline phrase.
- Sign-in/sign-up hero: a brand arrow that chases the pointer with a comet trail, plus a progress track that fills as the form is completed.
- Landing "Try the AI tools" playground (six tools with sample output) and a drag-to-compare before/after resume slider.
- Earlier hero arrow (leans toward the pointer, launches on click; since replaced by the arrow field), a scroll-progress arrow rail with section jumps, arrow accents on section headings and the closing call to action.
- Brand arrow traced from the supplied logo, animated on load, hover and click (respects reduced motion).
- Split-screen sign-in and sign-up pages with show/hide password, inline validation, confirm password and a live strength meter.
- Shared category mapping, frontend test coverage, accessibility checks, CI, and repository
  contribution/security documentation.

### Changed

- Redesigned interface: simpler landing page with an animated resume-check demo, one bundled
  font (Plus Jakarta Sans), consistent cards and spacing across every page, and a new logo and
  favicon.
- Template page: full-width grid with a right-edge Preview tab that opens a full-screen preview
  panel with a live template and colour switcher.
- Word downloads now follow the selected template layout, colour and font; the PDF button is
  labelled Download PDF.
- Resume headline is separate from target job category; PDF downloads use the browser print flow.
- Authentication, resume validation, model handling, and exports have regression coverage and
  hardened behavior.

### Fixed

- Blank trailing page in printed PDFs, filler values such as "0" or "N/A" from small AI models
  when importing resumes, and a dead saved-resumes page.
- Corrected account validation and token lifecycle, AI provider/model edge cases, and document
  export handling.
