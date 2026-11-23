import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BarChart3,
  Building2,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  Gauge,
  LayoutTemplate,
  ListChecks,
  LogIn,
  Mail,
  MailCheck,
  Search,
  ShieldCheck,
  Sparkles,
  SquarePlus,
  Trophy,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CountUp, Reveal } from "./effects";
import { HeroDecor, HeroScene } from "./HeroScene";
import { FeaturePlayground } from "./FeaturePlayground";
import { ResumeArrowGame } from "./ResumeArrowGame";
import { RecruitFlow } from "./RecruitFlow";
import { RotatingWords } from "./RotatingWords";

type Audience = "seeker" | "recruiter";

/** Brand blues used for icons and markers. */
const POP = ["#0040c1", "#2563eb", "#0ea5e9", "#1e3a8a"];

const HERO_WORDS = ["ready to send.", "ATS-friendly.", "interview-ready.", "uniquely yours."];
const RECRUIT_WORDS = [
  "with your whole team.",
  "for every kind of role.",
  "without losing a reply.",
  "from first email to offer.",
];

function Section({
  id,
  title,
  text,
  muted,
  children,
}: {
  title: string;
  text?: string;
  muted?: boolean;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn("scroll-mt-20 border-b border-border", muted && "bg-secondary/40")}
    >
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <Reveal>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
          {text && <p className="mt-2 max-w-2xl text-muted-foreground">{text}</p>}
        </Reveal>
        <div className="mt-8">{children}</div>
      </div>
    </section>
  );
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          {item}
        </li>
      ))}
    </ul>
  );
}

const STATS = [
  [13, "Recruitment stages", "Applied to hired, visible to both sides"],
  [6, "Email templates", "Invitations, scheduling, offers and more"],
  [20, "Resume templates", "10 layouts, each in sans and serif"],
  [5, "Live job boards", "Merged into one listing for candidates"],
] as const;

const SEEKER_FEATURES = [
  {
    icon: Search,
    title: "Browse and apply",
    text: "Search jobs published by recruiters by title, company, location, salary, experience or skill, then apply in one step.",
  },
  {
    icon: ListChecks,
    title: "Track your recruitment progress",
    text: "A live timeline for every application: shortlisted, email sent, interview scheduled, offer sent and hired, with dates.",
  },
  {
    icon: Mail,
    title: "Talk to recruiters",
    text: "Read recruiters' emails and interview details in one place and reply without leaving AI Resume Hub.",
  },
  {
    icon: Gauge,
    title: "Know your match",
    text: "Every job shows your match score, whether you meet its requirements and which skills to highlight.",
  },
  {
    icon: UserRound,
    title: "Profile and several resumes",
    text: "Keep a profile with a completion score and up to 10 resumes, and choose which one to send.",
  },
  {
    icon: LayoutTemplate,
    title: "Resume Builder",
    text: "A guided editor with 20 templates and PDF, Word, JSON or text downloads. Import a PDF, DOCX or scan to start.",
  },
] as const;

const RECRUITER_FEATURES = [
  {
    icon: Building2,
    title: "Your organisation's workspace",
    text: "Everyone with your company email shares one private portal: jobs, candidates, shortlists, emails and progress.",
  },
  {
    icon: Trophy,
    title: "Evaluate any kind of candidate",
    text: "Rank candidates against the job for developers, HR, sales, marketing, finance and more, with reasons and an AI assessment.",
  },
  {
    icon: MailCheck,
    title: "Email inside the platform",
    text: "Send interview invitations, offers and follow-ups from templates. Replies are analysed and suggest the next stage.",
  },
  {
    icon: ListChecks,
    title: "Candidate tracking",
    text: "Thirteen stages from applied to hired, with dates, history and notes. Candidates see the same progress.",
  },
  {
    icon: SquarePlus,
    title: "Jobs, interviews and pipeline",
    text: "Post jobs, schedule interviews without double bookings and move candidates on a drag-and-drop board.",
  },
  {
    icon: BarChart3,
    title: "Screening and analytics",
    text: "Bulk-rank the talent pool against a job description, export shortlists to Excel and follow the charts.",
  },
] as const;

/** The two ways into the platform, each with its own register and log-in buttons. */
const ENTRY = [
  {
    audience: "recruiter" as const,
    icon: BriefcaseBusiness,
    title: "For recruiters",
    text: "A private recruiting workspace for your organisation.",
    items: [
      "Register with your official company email (for example name@vdart.com)",
      "Discover candidates on the platform and on GitHub",
      "Evaluate resumes with AI for technical and non-technical roles",
      "Email candidates and let AI read their replies",
      "Track every candidate from application to hire",
    ],
    register: "Register as a recruiter",
  },
  {
    audience: "candidate" as const,
    icon: UserRound,
    title: "For candidates",
    text: "Everything you need to get hired, in one account.",
    items: [
      "Create a profile and upload or build your resume",
      "Discover jobs from recruiters and live job boards",
      "See your match and apply in one step",
      "Follow your application progress on a live timeline",
      "Read and answer recruiter messages",
    ],
    register: "Create a candidate account",
  },
] as const;

const HIGHLIGHTS = [
  {
    icon: Building2,
    title: "Organisation workspaces",
    text: "Recruiters join their company's portal through their work email domain. Colleagues share candidates and hiring progress; other organisations never see them.",
  },
  {
    icon: Sparkles,
    title: "AI resume analysis for every role",
    text: "Resumes are parsed for skills, education, certifications and experience, then matched to the job description, whether it is for a developer or a finance associate. GitHub is extra evidence for technical roles.",
  },
  {
    icon: MailCheck,
    title: "Integrated email with AI reply analysis",
    text: "Every message is kept on the candidate's profile. Replies are read for interest, interview confirmations, new dates and offer decisions, and the suggested update waits for a recruiter's approval.",
  },
  {
    icon: ListChecks,
    title: "Candidate recruitment tracking",
    text: "One shared journey per application, with dates and history. Recruiters update it; candidates follow it read-only, so both always see the same thing.",
  },
] as const;

const SEEKER_STEPS = [
  [
    "Create your profile",
    "Sign up, add your details and upload a resume, or build one in the Resume Builder.",
    ["Resume details are extracted for you", "Choose who sees your contact details"],
  ],
  [
    "Find and apply",
    "Browse jobs from recruiters, check your match and apply with the resume that fits.",
    ["Filters for salary, experience and skills", "One application per job, sent in seconds"],
  ],
  [
    "Track your progress",
    "Follow every application on a live timeline, read recruiter emails and reply in one place.",
    ["Dated history of every stage", "Interview details and calendar invites"],
  ],
] as const;

const PRIVACY = [
  [
    "Each portal sees only its own data",
    "Candidates see their own applications; recruiters see only their own organisation's jobs, candidates and emails. Every rule is enforced on the server.",
  ],
  [
    "You control your contact details",
    "Candidates can hide their email and phone number from recruiters. Recruiters can be required to wait for admin approval.",
  ],
  [
    "Real data only",
    "Dashboards count real records, and external candidates come live from authorised providers. Nothing is simulated.",
  ],
  [
    "Honest about limits",
    "Scores are explained guidance, not hiring decisions. AI reads replies and suggests updates, but only a recruiter can change a candidate's stage.",
  ],
] as const;

const FAQS = [
  [
    "Is it free to use?",
    "You can create an account, build resumes and apply for jobs without paying. AI writing tools need a language model, such as a local Ollama model, set up by the site owner.",
  ],
  [
    "How do I apply for a job?",
    "Sign up as a candidate, upload a resume or build one, then open Browse Jobs, pick a job and press Apply. Follow it under My Progress.",
  ],
  [
    "How do I get a recruiter account?",
    "Choose Recruiter and register with your official company email. You join your organisation's workspace automatically; personal addresses such as Gmail are not accepted. If the site requires approval, an administrator approves you first.",
  ],
  [
    "How is a match score calculated?",
    "Text similarity with the job plus skills, experience, projects and location. Each part is shown, and parts the job does not mention are left out.",
  ],
  [
    "Where do external candidates come from?",
    "Mainly from candidates registered on AI Resume Hub, for every kind of role. For technical roles recruiters can also search GitHub's public developer profiles, live and clearly labelled.",
  ],
  [
    "How do recruiters and candidates communicate?",
    "Recruiters email shortlisted candidates from the platform. Candidates read the message in their portal (and by email when it is set up) and can reply there. The whole conversation stays on the candidate's profile.",
  ],
  [
    "Can recruiters see my phone number and email?",
    "Only if you allow it. Switch it off in My Profile and recruiters still see your profile and resume, but not your contact details.",
  ],
  [
    "What can administrators do?",
    "Approve and manage recruiters and candidates, moderate job posts and reports, watch applications and API usage, read activity logs and change platform settings.",
  ],
  [
    "Can it read scanned PDFs?",
    "Yes, with built-in OCR for the first pages. A clear scan works best; very blurry ones fail with a message asking for a clearer file.",
  ],
] as const;

/** A static example of what a recruiter sees for one candidate (illustration only). */
function TrackingPreview() {
  const steps = ["Applied", "Shortlisted", "Email sent", "Interview", "Selected", "Offer", "Hired"];
  const reached = 3;
  return (
    <figure className="toon overflow-hidden" aria-label="Example: tracking a candidate">
      <div className="border-b border-border bg-card px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">
          Candidate tracking · example
        </p>
        <p className="mt-1 font-semibold">Priya S. · Marketing Executive</p>
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {steps.map((step, index) => (
            <span
              key={step}
              className={cn(
                "h-1.5 flex-1 rounded-full",
                index <= reached ? "bg-primary" : "bg-muted",
              )}
            />
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Step 4 of 7 shown · Interview scheduled · next: interviewed
        </p>
      </div>
      <div className="space-y-3 p-5 text-sm">
        <div className="ml-auto max-w-[85%] rounded-xl border border-primary/20 bg-primary/5 p-3">
          <p className="text-xs text-muted-foreground">You · Interview invitation</p>
          <p className="mt-1">Could you join a 30-minute call on Monday at 10am?</p>
        </div>
        <div className="max-w-[85%] rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Candidate · reply</p>
          <p className="mt-1">Thank you! I confirm Monday at 10am. See you then.</p>
          <div className="mt-2 rounded-lg bg-secondary/60 p-2 text-xs">
            <p className="flex items-center gap-1 font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> AI analysis
            </p>
            <p className="mt-0.5">Interested · Interview confirmed</p>
            <p className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <span>
                Suggested stage: <strong>Interview scheduled</strong>
              </span>
              <span className="rounded-md bg-primary px-2 py-0.5 font-semibold text-primary-foreground">
                Apply
              </span>
            </p>
          </div>
        </div>
      </div>
      <figcaption className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
        Illustration. Stage changes from replies always wait for a recruiter.
      </figcaption>
    </figure>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="space-y-3">
      {FAQS.map(([question, answer], index) => {
        const isOpen = open === index;
        return (
          <div key={question} className="toon toon-hover">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : index)}
              className="flex w-full items-center justify-between gap-4 p-4 text-left font-semibold"
            >
              {question}
              <ChevronDown
                className={cn(
                  "h-5 w-5 shrink-0 text-primary transition-transform duration-300",
                  isOpen && "rotate-180",
                )}
              />
            </button>
            <div
              className={cn(
                "grid transition-all duration-300",
                isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="overflow-hidden">
                <p className="px-4 pb-4 text-sm leading-6 text-muted-foreground">{answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LandingPage({ isStaff }: { isStaff: boolean }) {
  const [audience, setAudience] = useState<Audience>("seeker");
  const recruiter = audience === "recruiter";
  const features = recruiter ? RECRUITER_FEATURES : SEEKER_FEATURES;

  return (
    <div className="min-h-screen overflow-x-clip bg-background">
      <section className="hero-brand relative overflow-hidden text-white">
        <HeroDecor />
        <div className="relative mx-auto grid max-w-7xl items-center gap-8 px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-6 [&>*]:min-w-0">
          <div>
            <div
              role="tablist"
              aria-label="Who are you?"
              className="fade-up mb-7 grid w-[19rem] max-w-full grid-cols-2 rounded-full bg-white/10 p-1 ring-1 ring-white/20"
            >
              {(
                [
                  ["seeker", "For candidates"],
                  ["recruiter", "For recruiters"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={audience === key}
                  onClick={() => setAudience(key)}
                  className={cn(
                    "rounded-full px-4 py-2 text-center text-sm font-semibold transition-all",
                    audience === key
                      ? "bg-white text-[var(--brand-strong)] shadow"
                      : "text-white/80 hover:text-white",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <h1 className="fade-up min-h-[2.5em] font-display text-5xl font-extrabold leading-[1.1] tracking-tight sm:text-6xl">
              {recruiter ? (
                <>
                  Recruit <RotatingWords key="r" words={RECRUIT_WORDS} />
                </>
              ) : (
                <>
                  Build a resume that is <RotatingWords key="s" words={HERO_WORDS} />
                </>
              )}
            </h1>
            <p
              className="fade-up mt-5 min-h-[6rem] max-w-xl text-lg leading-8 text-white/80"
              style={{ animationDelay: "100ms" }}
            >
              {recruiter
                ? "Your organisation's own recruiting workspace: discover and evaluate candidates for any role with AI, email them from the platform and track every hire."
                : "Build a resume, discover jobs, apply in one step and follow your application on a live timeline, with recruiter messages in one place."}
            </p>
            <div className="fade-up mt-8 flex flex-wrap gap-4" style={{ animationDelay: "200ms" }}>
              <Button
                asChild
                size="lg"
                className="hero-cta group h-12 px-8 text-base hover:bg-white"
              >
                <Link to="/signup" search={{ role: recruiter ? "recruiter" : "candidate" }}>
                  {recruiter ? "Register with your work email" : "Create a candidate account"}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 border-white/40 bg-transparent px-8 text-base text-white hover:bg-white hover:text-[var(--hero-ink)]"
              >
                <Link to="/login">Log in</Link>
              </Button>
            </div>
            <ul
              className="fade-up mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/80"
              style={{ animationDelay: "260ms" }}
            >
              {(recruiter
                ? [
                    "One private workspace per company",
                    "Technical and non-technical roles",
                    "AI suggests, you decide",
                  ]
                : ["Free to start", "PDF, DOCX and scanned files", "Live progress tracking"]
              ).map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-sky-300" />
                  {item}
                </li>
              ))}
            </ul>
            <a
              href="#play"
              className="mt-10 inline-flex items-center gap-2 text-sm font-medium text-white/70 hover:text-white"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15">
                <ChevronDown className="h-4 w-4" />
              </span>
              Scroll down and play
            </a>
          </div>
          <div className="fade-up" style={{ animationDelay: "150ms" }}>
            <HeroScene audience={audience} />
          </div>
        </div>
      </section>
      <div className="border-b border-border bg-card">
        <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 md:grid-cols-4">
          {STATS.map(([value, label, note], index) => (
            <div key={label} className="flex items-start gap-3">
              <span
                className="mt-1 h-10 w-1.5 shrink-0 rounded-full"
                style={{ background: POP[index % POP.length] }}
                aria-hidden="true"
              />
              <div>
                <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-display text-3xl font-extrabold tracking-tight text-primary">
                  <CountUp value={value} />
                </dd>
                <p className="mt-1 text-xs text-muted-foreground">{note}</p>
              </div>
            </div>
          ))}
        </dl>
      </div>

      <Section
        id="get-started"
        title="Two ways in"
        text="Choose your side. Recruiters work inside their organisation's private workspace; candidates manage their profile, applications and messages."
      >
        <div className="grid gap-5 lg:grid-cols-2">
          {ENTRY.map((entry, index) => (
            <Reveal
              as="article"
              delay={index * 90}
              key={entry.title}
              className="toon toon-hover flex flex-col p-6 sm:p-8"
              aria-label={entry.title}
            >
              <span
                className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-md"
                style={{ background: POP[index % POP.length] }}
              >
                <entry.icon className="h-6 w-6" />
              </span>
              <h3 className="mt-4 font-display text-2xl font-bold">{entry.title}</h3>
              <p className="mt-1 text-muted-foreground">{entry.text}</p>
              <Bullets items={entry.items} />
              <div className="mt-auto flex flex-wrap gap-3 pt-6">
                <Button asChild>
                  <Link to="/signup" search={{ role: entry.audience }}>
                    <UserPlus /> {entry.register}
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/login">
                    <LogIn /> Log in
                  </Link>
                </Button>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />A separate Admin Portal
          lets platform administrators approve recruiters, moderate jobs and manage integrations.
        </p>
      </Section>

      <Section
        id="platform"
        title="One platform for the whole hiring journey"
        text="From finding the right person to the signed offer, with AI that explains itself and never acts without a recruiter."
        muted
      >
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="grid gap-5 sm:grid-cols-2">
            {HIGHLIGHTS.map((item, index) => (
              <Reveal as="article" delay={index * 80} key={item.title} className="toon p-5">
                <item.icon className="h-6 w-6 text-primary" aria-hidden="true" />
                <h3 className="mt-3 font-semibold">{item.title}</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.text}</p>
              </Reveal>
            ))}
          </div>
          <Reveal delay={120}>
            <TrackingPreview />
          </Reveal>
        </div>
      </Section>

      <Section
        id="play"
        title="Play: Resume Arrow"
        text={
          recruiter
            ? "Aim the arrow at the strongest candidates to build a shortlist. Skip the weak matches."
            : "Aim the arrow at the skills a job needs to raise your match. Avoid the resume mistakes."
        }
        muted
      >
        <div className="mx-auto max-w-3xl">
          <ResumeArrowGame audience={audience} />
        </div>
      </Section>

      <Section
        id="features"
        title={recruiter ? "Hire faster, with reasons" : "Everything a candidate needs"}
        text={
          recruiter
            ? "Everything in the Recruiter Portal, from the first job post to the hire."
            : "Everything in the Candidate Portal, from the first resume to the offer."
        }
      >
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, index) => (
            <Reveal
              as="article"
              delay={index * 70}
              key={`${audience}-${feature.title}`}
              className="toon toon-hover p-6"
            >
              <span
                className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-md"
                style={{ background: POP[index % POP.length] }}
              >
                <feature.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-lg font-semibold">{feature.title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{feature.text}</p>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section
        id="how-it-works"
        title={recruiter ? "From job post to hire" : "How it works"}
        text={recruiter ? "Click through the five steps of the recruiter workflow." : undefined}
        muted
      >
        {recruiter ? (
          <RecruitFlow />
        ) : (
          <ol className="grid gap-5 md:grid-cols-3">
            {SEEKER_STEPS.map(([title, text, points], index) => (
              <Reveal as="li" delay={index * 90} key={title} className="toon toon-hover group p-6">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground transition-transform duration-300 group-hover:scale-110">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{text}</p>
                <Bullets items={points} />
              </Reveal>
            ))}
          </ol>
        )}
      </Section>

      <Section
        id="ai-tools"
        title="Try the AI tools"
        text="Pick a tool and press run to watch what it does. These are samples; in AI Studio the tools work on your own resume, using a local model if you set one up."
      >
        <FeaturePlayground />
      </Section>

      <Section title="Built to be trusted" muted>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {PRIVACY.map(([title, text], index) => (
            <Reveal as="article" delay={index * 90} key={title} className="toon toon-hover p-5">
              <Check className="h-5 w-5 text-primary" />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section id="faq" title="Questions">
        <div className="max-w-3xl">
          <Faq />
        </div>
      </Section>

      <section className="hero-brand relative overflow-hidden text-white">
        <HeroDecor />
        <Reveal className="relative mx-auto max-w-4xl px-4 py-16 text-center sm:px-6">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Hire as a team, or get hired with clarity
          </h2>
          <p className="mx-auto mt-2 max-w-md text-white/80">
            Recruiters register with their company email. Candidates can start with any email.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" className="hero-cta group px-8 hover:bg-white">
              <Link to="/signup" search={{ role: "recruiter" }}>
                I'm recruiting
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="border-white/40 bg-transparent px-8 text-white hover:bg-white hover:text-[var(--hero-ink)]"
            >
              <Link to="/signup" search={{ role: "candidate" }}>
                I'm a candidate
              </Link>
            </Button>
          </div>
        </Reveal>
      </section>

      {isStaff && (
        <section className="border-t border-border">
          <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
            <Button asChild variant="outline">
              <Link to="/admin-panel">Open Admin Panel</Link>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
