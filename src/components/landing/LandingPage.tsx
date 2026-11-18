import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  ChevronDown,
  ClipboardList,
  Gauge,
  Globe,
  LayoutTemplate,
  Search,
  ShieldCheck,
  Sparkles,
  SquarePlus,
  Trophy,
  UserRound,
  Users,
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
const RECRUIT_WORDS = ["with reasons.", "in minutes.", "without guesswork.", "all in one place."];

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
  [3, "Portals", "Candidate, recruiter and admin"],
  [20, "Resume templates", "10 layouts, each in sans and serif"],
  [2, "Candidate sources", "Internal database and external APIs"],
  [8, "Application stages", "From applied to hired, all tracked"],
] as const;

const SEEKER_FEATURES = [
  {
    icon: Search,
    title: "Browse and apply",
    text: "Search jobs published by recruiters by title, company, location, salary, experience or skill, then apply in one step.",
  },
  {
    icon: ClipboardList,
    title: "Track every application",
    text: "See each status change, from under review to shortlisted, interview and offer, plus interview times and links.",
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
  {
    icon: Sparkles,
    title: "AI writing help",
    text: "Draft a summary, rewrite a bullet or write a cover letter. Suggestions are always optional.",
  },
] as const;

const RECRUITER_FEATURES = [
  {
    icon: SquarePlus,
    title: "Post and manage jobs",
    text: "Publish posts with salary, experience, skills and eligibility. Save drafts, edit, close or reopen them any time.",
  },
  {
    icon: Trophy,
    title: "Applicants ranked with reasons",
    text: "Every applicant gets an explainable match score and an eligibility check against your criteria.",
  },
  {
    icon: CalendarClock,
    title: "Decisions and interviews",
    text: "Shortlist, reject, make offers and schedule interviews. Candidates are notified of every change.",
  },
  {
    icon: Users,
    title: "Internal candidate search",
    text: "Search every resume on the platform by skills, experience, education and location, with the original file.",
  },
  {
    icon: Globe,
    title: "External candidate search",
    text: "Find real candidates outside the platform through authorised APIs, each clearly labelled with its source.",
  },
  {
    icon: BarChart3,
    title: "Screening and analytics",
    text: "Bulk-rank the talent pool against a job, export shortlists to Excel, email candidates and follow the charts.",
  },
] as const;

const PORTALS = [
  {
    icon: UserRound,
    title: "Candidate Portal",
    text: "For job seekers.",
    items: [
      "Dashboard with applications, interviews and open jobs",
      "Browse Jobs and apply with a chosen resume",
      "My Applications with full status history",
      "Profile, several resumes and the Resume Builder",
    ],
    who: "Sign up as a job seeker",
  },
  {
    icon: BriefcaseBusiness,
    title: "Recruiter Portal",
    text: "For hiring teams.",
    items: [
      "Post, edit, close and delete job posts",
      "Applications ranked by explainable match",
      "Internal and external candidate search",
      "Shortlists, interviews and analytics",
    ],
    who: "Sign up as a recruiter",
  },
  {
    icon: ShieldCheck,
    title: "Admin Portal",
    text: "For the people who run the platform.",
    items: [
      "Approve, activate or remove any account",
      "Moderate job posts and reports",
      "API integrations and usage monitoring",
      "Platform analytics, activity logs and settings",
    ],
    who: "For platform administrators",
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
    "Follow every application, get notified of decisions and see interview details.",
    ["Full status history", "Withdraw while a decision is pending"],
  ],
] as const;

const PRIVACY = [
  [
    "Each portal sees only its own data",
    "Candidates see their own applications, recruiters only applicants to their own posts, and every rule is enforced on the server.",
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
    "Scores are explained guidance, not hiring decisions. AI suggestions never change anything without you.",
  ],
] as const;

const FAQS = [
  [
    "Is it free to use?",
    "You can create an account, build resumes and apply for jobs without paying. AI writing tools need a language model, such as a local Ollama model, set up by the site owner.",
  ],
  [
    "How do I apply for a job?",
    "Sign up as a job seeker, upload a resume or build one, then open Browse Jobs, pick a job and press Apply. Track it under My Applications.",
  ],
  [
    "How do I get a recruiter account?",
    "Choose Recruiter when you create your account. If the site requires approval, an administrator approves you and you are notified.",
  ],
  [
    "How is a match score calculated?",
    "Text similarity with the job plus skills, experience, projects and location. Each part is shown, and parts the job does not mention are left out.",
  ],
  [
    "Where do external candidates come from?",
    "From GitHub's public developer profiles, searched live when a recruiter asks. Each result shows its source and nothing is invented.",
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
                  ["seeker", "I'm job hunting"],
                  ["recruiter", "I'm hiring"],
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
                  Hire smarter, <RotatingWords key="r" words={RECRUIT_WORDS} />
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
                ? "Post jobs, rank every applicant with a score you can explain, search candidates inside and outside the platform, and schedule interviews."
                : "Build a resume, find jobs posted by recruiters, apply in one step and follow every application from review to offer."}
            </p>
            <div className="fade-up mt-8 flex flex-wrap gap-4" style={{ animationDelay: "200ms" }}>
              <Button
                asChild
                size="lg"
                className="hero-cta group h-12 px-8 text-base hover:bg-white"
              >
                <Link to="/signup">
                  {recruiter ? "Start screening" : "Create my resume"}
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
              {[
                "Free to start",
                "PDF, DOCX and scanned files",
                "AI can run on your own machine",
              ].map((item) => (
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
        id="portals"
        title="Three portals, one platform"
        text="Candidates, recruiters and administrators each get their own dashboard and navigation, all on the same live data."
      >
        <div className="grid gap-5 lg:grid-cols-3">
          {PORTALS.map((portal, index) => (
            <Reveal
              as="article"
              delay={index * 90}
              key={portal.title}
              className="toon toon-hover flex flex-col p-6"
            >
              <span
                className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-md"
                style={{ background: POP[index % POP.length] }}
              >
                <portal.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-lg font-semibold">{portal.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{portal.text}</p>
              <Bullets items={portal.items} />
              <p className="mt-auto pt-4 text-xs font-medium text-primary">{portal.who}</p>
            </Reveal>
          ))}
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
        title={recruiter ? "Hire faster, with reasons" : "Everything a job seeker needs"}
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
            Build a resume or screen a talent pool
          </h2>
          <p className="mx-auto mt-2 max-w-md text-white/80">
            One account, one place for job seekers and recruiters.
          </p>
          <Button asChild size="lg" className="hero-cta group mt-6 px-8 hover:bg-white">
            <Link to="/signup">
              Get started
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </Button>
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
