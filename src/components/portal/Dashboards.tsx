import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Ban,
  Briefcase,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock3,
  FilePenLine,
  FolderArchive,
  Globe,
  Hourglass,
  ListChecks,
  Search,
  ShieldAlert,
  SquarePlus,
  Star,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/recruiting/widgets";
import { MultiTrend } from "./charts";
import type {
  AdminDashboard,
  ApplicationRow,
  CandidateDashboard,
  InterviewRow,
  RecruiterDashboard,
} from "@/lib/portalApi";
import { ApplicationBadge, StatCard } from "./ui";
import { cn } from "@/lib/utils";

type Step = {
  done: boolean;
  title: string;
  text: string;
  to: string;
  search?: Record<string, string>;
};

/** First steps for a new account. Hidden once every step is done. */
function GettingStarted({ title, steps }: { title: string; steps: Step[] }) {
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;
  return (
    <section className="toon p-5" aria-labelledby="getting-started-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="getting-started-heading" className="font-display text-lg font-bold">
          {title}
        </h2>
        <span className="text-sm text-muted-foreground">
          {done} of {steps.length} done
        </span>
      </div>
      <Progress value={(done / steps.length) * 100} className="mt-3" aria-label="Setup progress" />
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => (
          <li key={step.title}>
            <Link
              to={step.to}
              search={step.search}
              className={cn(
                "flex h-full gap-3 rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                step.done
                  ? "border-border bg-secondary/40"
                  : "border-primary/30 hover:border-primary hover:bg-primary/5",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  step.done
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-primary text-primary-foreground",
                )}
                aria-hidden="true"
              >
                {step.done ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-sm font-semibold",
                    step.done && "text-muted-foreground line-through",
                  )}
                >
                  {step.title}
                  <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
                </span>
                <span className="block text-xs text-muted-foreground">{step.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
import { formatDateTime, relativeTime } from "./hooks";

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="toon p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function ApplicationList({
  rows,
  showCandidate,
}: {
  rows: ApplicationRow[];
  showCandidate?: boolean;
}) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="truncate font-medium">{showCandidate ? row.candidate : row.job_title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {showCandidate ? `${row.job_title} · ` : `${row.company} · `}
              {relativeTime(row.created_at)}
              {row.match_score !== null && ` · match ${Math.round(row.match_score)}`}
            </p>
          </div>
          <ApplicationBadge status={row.status} label={row.status_label} />
        </li>
      ))}
    </ul>
  );
}

function InterviewList({ rows, showCandidate }: { rows: InterviewRow[]; showCandidate?: boolean }) {
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start gap-3 rounded-lg border border-border p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 text-sm">
            <p className="font-medium">
              {showCandidate
                ? `${row.candidate} · ${row.job_title}`
                : `${row.job_title}, ${row.company}`}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDateTime(row.scheduled_at)} · {row.mode}
              {row.location ? ` · ${row.location}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CandidateHome({ data }: { data: CandidateDashboard }) {
  const s = data.stats;
  return (
    <div className="space-y-6">
      <GettingStarted
        title="Get started"
        steps={[
          {
            done: data.resume_count > 0,
            title: "Add your resume",
            text: "Upload one or build it in the Resume Builder.",
            to: "/my-resumes",
          },
          {
            done: data.profile_completion >= 70,
            title: "Complete your profile",
            text: `Now ${data.profile_completion}% complete. Recruiters see it.`,
            to: "/profile",
          },
          {
            done: Boolean(data.job_status),
            title: "Set your job status",
            text: "Tell recruiters if you are open to work.",
            to: "/profile",
          },
          {
            done: Boolean(data.has_applied),
            title: "Apply to a job",
            text: "Then follow it under My Progress.",
            to: "/browse-jobs",
          },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Jobs applied for"
          value={s.applied}
          icon={ClipboardList}
          to="/my-applications"
        />
        <StatCard
          label="Under review"
          value={s.under_review}
          icon={Clock3}
          tone="info"
          to="/my-applications"
          search={{ status: "applied,under_review" }}
        />
        <StatCard
          label="Shortlisted"
          value={s.shortlisted}
          icon={Star}
          tone="success"
          to="/my-applications"
          search={{
            status:
              "shortlisted,email_sent,interview_scheduled,interviewed,assessment_pending,selected,offer_sent,offer_accepted,hired",
          }}
        />
        <StatCard
          label="Rejected"
          value={s.rejected}
          icon={Ban}
          tone="danger"
          to="/my-applications"
          search={{ status: "rejected" }}
        />
        <StatCard
          label="Interviews scheduled"
          value={s.interviews}
          icon={CalendarClock}
          tone="warning"
          to="/my-applications"
          search={{ status: "interview_scheduled" }}
        />
        <StatCard
          label="Job opportunities"
          value={s.available_jobs}
          icon={Briefcase}
          tone="muted"
          to="/browse-jobs"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title="Recommended for you"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/browse-jobs">
                Browse all <ArrowRight />
              </Link>
            </Button>
          }
        >
          {data.recommended_jobs.length ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.recommended_jobs.map((job) => (
                <li key={job.id}>
                  <Link
                    to="/browse-jobs"
                    search={{ job: String(job.id) }}
                    className="toon-hover block rounded-lg border border-border p-4"
                  >
                    <p className="font-semibold">{job.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                    </p>
                    <p className="mt-2 text-xs font-medium text-primary">
                      {data.resume_count === 0 && data.profile_completion < 30
                        ? "Add a resume to see your match"
                        : `Match ${Math.round(job.score)}/100${
                            job.eligible ? " · You meet the requirements" : ""
                          }`}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title={
                s.available_jobs ? "You have applied to every open job" : "No open jobs right now"
              }
              message={
                s.available_jobs
                  ? "New posts will appear here, ranked by how well they match you."
                  : "When recruiters publish jobs they appear here, ranked by how well they match you."
              }
            />
          )}
        </Panel>

        <Panel title="Your profile">
          <p className="text-sm text-muted-foreground">
            Profile {data.profile_completion}% complete · {data.resume_count}{" "}
            {data.resume_count === 1 ? "resume" : "resumes"}
          </p>
          <Progress
            value={data.profile_completion}
            className="mt-2"
            aria-label="Profile completion"
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/profile">
                <UserRound /> Edit profile
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/my-resumes">
                <FolderArchive /> My resumes
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/resume-builder" search={{ resume: undefined }}>
                <FilePenLine /> Resume Builder
              </Link>
            </Button>
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Recent applications"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/my-applications">
                View all <ArrowRight />
              </Link>
            </Button>
          }
        >
          {data.recent_applications.length ? (
            <ApplicationList rows={data.recent_applications} />
          ) : (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No applications yet"
              message="Apply for a job and you can follow its progress here."
            />
          )}
        </Panel>
        <Panel title="Upcoming interviews">
          {data.upcoming_interviews.length ? (
            <InterviewList rows={data.upcoming_interviews} />
          ) : (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="No interviews scheduled"
              message="Interview invitations from recruiters will appear here."
            />
          )}
        </Panel>
      </div>
    </div>
  );
}

export function RecruiterHome({ data }: { data: RecruiterDashboard }) {
  if (data.pending_approval) {
    return (
      <EmptyState
        icon={<Hourglass className="h-5 w-5" />}
        title="Waiting for approval"
        message="Your recruiter account has been created. A colleague already in your company's workspace (or an administrator) needs to approve you before you can see its jobs and candidates. You will get a notification when that happens."
        action={
          <Button asChild variant="outline">
            <Link to="/resume-builder" search={{ resume: undefined }}>
              Open the Resume Builder meanwhile
            </Link>
          </Button>
        }
      />
    );
  }
  const s = data.stats;
  return (
    <div className="space-y-6">
      <GettingStarted
        title={data.organization ? `Get started with ${data.organization}` : "Get started"}
        steps={[
          {
            done: s.active_posts + s.closed_posts > 0,
            title: "Post your first job",
            text: "Candidates apply and are ranked for you.",
            to: "/post-job",
            search: {},
          },
          {
            done: s.applications > 0,
            title: "Find candidates",
            text: "Browse and rank registered candidates for a job.",
            to: "/browse-candidates",
          },
          {
            done: Boolean(data.has_messages),
            title: "Email a candidate",
            text: "Open someone in Candidate Tracking and send an email.",
            to: "/candidate-tracking",
          },
          {
            done: (data.team_size ?? 1) > 1,
            title: "Invite your colleagues",
            text: data.organization_domain
              ? `Anyone who registers with an @${data.organization_domain} email joins you.`
              : "Colleagues join by registering with your company email domain.",
            to: "/organization",
          },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Candidates available"
          value={s.candidates}
          icon={Users}
          to="/talent-pool"
          hint="In the internal database"
        />
        <StatCard
          label="Eligible candidates"
          value={s.eligible}
          icon={CheckCircle2}
          tone="success"
          to="/applications"
          search={{ eligible: "1" }}
          hint="Applicants meeting your criteria"
        />
        <StatCard
          label="Applications received"
          value={s.applications}
          icon={ClipboardList}
          tone="info"
          to="/applications"
        />
        <StatCard
          label="Shortlisted"
          value={s.shortlisted}
          icon={Star}
          tone="success"
          to="/shortlisted"
        />
        <StatCard
          label="Rejected"
          value={s.rejected}
          icon={Ban}
          tone="danger"
          to="/applications"
          search={{ status: "rejected" }}
        />
        <StatCard
          label="Interviews scheduled"
          value={s.interviews}
          icon={CalendarClock}
          tone="warning"
          to="/interviews"
        />
        <StatCard
          label="Active posts"
          value={s.active_posts}
          icon={Briefcase}
          to="/manage-jobs"
          search={{ status: "open" }}
        />
        <StatCard
          label="Closed posts"
          value={s.closed_posts}
          icon={FolderArchive}
          tone="muted"
          to="/manage-jobs"
          search={{ status: "closed" }}
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/post-job" search={{ id: undefined }}>
            <SquarePlus /> Post a job
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/candidate-tracking">
            <ListChecks /> Candidate tracking
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/browse-candidates">
            <Users /> Browse candidates
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/browse-candidates" search={{ tab: "external" }}>
            <Globe /> External candidates
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="Latest applications"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/applications">
                View all <ArrowRight />
              </Link>
            </Button>
          }
        >
          {data.recent_applications.length ? (
            <ApplicationList rows={data.recent_applications} showCandidate />
          ) : (
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No applications yet"
              message="Applications to your posts appear here as soon as candidates apply."
            />
          )}
        </Panel>
        <div className="space-y-6">
          <Panel title="Upcoming interviews">
            {data.upcoming_interviews.length ? (
              <InterviewList rows={data.upcoming_interviews} showCandidate />
            ) : (
              <p className="text-sm text-muted-foreground">No interviews scheduled.</p>
            )}
          </Panel>
          <Panel
            title="Your recruitment posts"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/manage-jobs">
                  Manage <ArrowRight />
                </Link>
              </Button>
            }
          >
            {data.jobs.length ? (
              <ul className="divide-y divide-border text-sm">
                {data.jobs.map((job) => (
                  <li key={job.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link
                      to="/applications"
                      search={{ job: String(job.id) }}
                      className="min-w-0 truncate font-medium hover:text-primary"
                    >
                      {job.title}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {job.applications} applicants · {job.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">You have not posted any jobs yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

export function AdminHome({ data }: { data: AdminDashboard }) {
  const s = data.stats;
  const chart = data.activity.days.map((day, index) => ({
    label: new Date(day).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
    signups: data.activity.signups[index],
    applications: data.activity.applications[index],
    jobs: data.activity.jobs[index],
  }));
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Registered candidates"
          value={s.candidates}
          icon={UserRound}
          to="/admin-candidates"
        />
        <StatCard
          label="Registered recruiters"
          value={s.recruiters}
          icon={BriefcaseBusiness}
          to="/admin-recruiters"
          hint={s.pending_recruiters ? `${s.pending_recruiters} waiting for approval` : undefined}
        />
        <StatCard
          label="Active job postings"
          value={s.active_jobs}
          icon={Briefcase}
          tone="info"
          to="/admin-jobs"
        />
        <StatCard
          label="Applications"
          value={s.applications}
          icon={ClipboardList}
          to="/admin-applications"
        />
        <StatCard
          label="Shortlisted candidates"
          value={s.shortlisted}
          icon={Star}
          tone="success"
          to="/admin-applications"
          search={{
            status:
              "shortlisted,email_sent,interview_scheduled,interviewed,assessment_pending,selected,offer_sent,offer_accepted,hired",
          }}
        />
        <StatCard
          label="Successful placements"
          value={s.placements}
          icon={Trophy}
          tone="success"
          to="/admin-applications"
          search={{ status: "hired" }}
        />
        <StatCard
          label="External API searches"
          value={s.external_searches}
          icon={Globe}
          tone="muted"
          to="/admin-integrations"
        />
        <StatCard
          label="Open job reports"
          value={s.open_reports}
          icon={ShieldAlert}
          tone={s.open_reports ? "danger" : "muted"}
          to="/admin-jobs"
          search={{ tab: "reports" }}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Platform activity, last 14 days">
          <MultiTrend
            data={chart}
            xKey="label"
            series={[
              { key: "signups", label: "Sign-ups" },
              { key: "applications", label: "Applications" },
              { key: "jobs", label: "Job posts" },
            ]}
            title="Platform activity"
          />
        </Panel>
        <Panel
          title="Recent activity"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/activity-logs">
                All logs <ArrowRight />
              </Link>
            </Button>
          }
        >
          {data.recent_activity.length ? (
            <ul className="space-y-3 text-sm">
              {data.recent_activity.map((log) => (
                <li key={log.id}>
                  <p>{log.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {log.actor || "system"} · {relativeTime(log.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No activity yet.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
