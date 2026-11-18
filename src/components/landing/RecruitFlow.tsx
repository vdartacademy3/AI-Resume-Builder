import { BarChart3, CalendarClock, ClipboardList, SquarePlus, Users } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";
import { Reveal } from "./effects";

const STAGES = [
  {
    icon: SquarePlus,
    title: "Post a job",
    text: "Describe the role, salary, experience, required skills and who is eligible, then publish.",
    points: [
      "Save as a draft until it is ready",
      "Published posts reach every candidate at once",
      "Close or reopen any time",
    ],
  },
  {
    icon: ClipboardList,
    title: "Receive applications",
    text: "Candidates apply with the resume they choose; each one is scored against your post.",
    points: [
      "Explainable match score for every applicant",
      "Eligibility checked against your minimums",
      "You are notified of each new application",
    ],
  },
  {
    icon: Users,
    title: "Search for more",
    text: "Look beyond applicants: search every resume on the platform, or real candidates through external APIs.",
    points: [
      "Internal search by skills, experience, education and location",
      "External search labelled with its source",
      "Bulk screening of the talent pool against a job",
    ],
  },
  {
    icon: CalendarClock,
    title: "Shortlist and interview",
    text: "Move candidates forward, keep private notes and schedule interviews with a link or address.",
    points: [
      "Candidates see every update in their portal",
      "Interviews can be completed or cancelled",
      "Email templates and Excel export",
    ],
  },
  {
    icon: BarChart3,
    title: "Hire and analyse",
    text: "Make offers, mark hires and follow your pipeline on the dashboard and analytics.",
    points: [
      "Live counts of eligible, shortlisted and rejected",
      "Skills and score charts with table views",
      "A full history of every decision",
    ],
  },
] as const;

/** Clickable stepper that walks through the recruiter workflow. */
export function RecruitFlow() {
  const [active, setActive] = useState(0);
  const stage = STAGES[active];
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div role="tablist" aria-label="Recruiter workflow" className="space-y-2">
        {STAGES.map((s, i) => (
          <button
            key={s.title}
            role="tab"
            id={`flow-tab-${i}`}
            aria-selected={i === active}
            aria-controls="flow-panel"
            type="button"
            onClick={() => setActive(i)}
            className={cn(
              "toon toon-hover flex w-full items-center gap-3 p-3 text-left transition-all",
              i === active && "border-primary ring-2 ring-primary/30",
            )}
          >
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                i === active ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
              )}
            >
              <s.icon className="h-4 w-4" />
            </span>
            <span className="font-semibold">
              {i + 1}. {s.title}
            </span>
          </button>
        ))}
      </div>
      <Reveal key={active} className="toon p-6">
        <div id="flow-panel" role="tabpanel" aria-labelledby={`flow-tab-${active}`}>
          <stage.icon className="h-8 w-8 text-primary" />
          <h3 className="mt-3 text-xl font-semibold">{stage.title}</h3>
          <p className="mt-1 text-muted-foreground">{stage.text}</p>
          <ul className="mt-4 space-y-2 text-sm">
            {stage.points.map((p) => (
              <li key={p} className="rounded-lg bg-secondary px-3 py-2">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </div>
  );
}
