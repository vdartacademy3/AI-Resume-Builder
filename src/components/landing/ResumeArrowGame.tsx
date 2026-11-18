import { Link } from "@tanstack/react-router";
import { Check, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { prefersReducedMotion } from "@/components/brand/arrowCanvas";
import { ArrowMark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Audience = "seeker" | "recruiter";
type Target = { id: string; label: string; good: boolean };
type Body = { x: number; y: number; vx: number; vy: number };

const SEEKER_JOBS = [
  { label: "Data analyst", good: ["SQL", "Excel", "Tableau", "Python"] },
  { label: "Frontend dev", good: ["React", "TypeScript", "Git", "CSS"] },
  { label: "Business analyst", good: ["JIRA", "BRD", "Agile", "SQL"] },
] as const;
const MISTAKES = ["Typos", "Photo", "Three pages", "Vague objective", "Unrelated hobbies"];

const RECRUIT_ROLES = [
  {
    label: "Data analyst",
    good: ["Rohan 94%", "Meera 88%", "Asha 81%"],
    bad: ["Sam 34%", "Leo 41%", "Nina 27%"],
  },
  {
    label: "Frontend dev",
    good: ["Karan 96%", "Priya 85%", "Vik 78%"],
    bad: ["Om 22%", "Tara 38%", "Dev 30%"],
  },
  {
    label: "Business analyst",
    good: ["Asha 92%", "Divya 86%", "Ravi 79%"],
    bad: ["Ben 25%", "Lia 33%", "Joe 40%"],
  },
] as const;

/** The brand arrow's tip points slightly down-right in its artwork; aim compensates. */
const ARROW_TILT = 15.6;
const LAUNCHER = { x: 0.13, y: 0.55 };
const PENALTY = 15;

function buildTargets(audience: Audience, round: number): Target[] {
  if (audience === "seeker") {
    const job = SEEKER_JOBS[round % SEEKER_JOBS.length];
    const mistakes = [0, 1, 2].map((i) => MISTAKES[(round + i * 2) % MISTAKES.length]);
    return [
      ...job.good.map((label) => ({ id: `g-${label}`, label, good: true })),
      ...mistakes.map((label) => ({ id: `b-${label}`, label, good: false })),
    ];
  }
  const role = RECRUIT_ROLES[round % RECRUIT_ROLES.length];
  return [
    ...role.good.map((label) => ({ id: `g-${label}`, label, good: true })),
    ...role.bad.map((label) => ({ id: `b-${label}`, label, good: false })),
  ];
}

function spawn(count: number): Body[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.05 + Math.random() * 0.05;
    return {
      x: 0.4 + ((index % 3) * 0.25 + Math.random() * 0.08),
      y: 0.18 + Math.floor(index / 3) * 0.32 + Math.random() * 0.1,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    };
  });
}

function ScoreRing({ score }: { score: number }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  return (
    <div
      className="relative h-16 w-16 shrink-0"
      role="img"
      aria-label={`Score ${score} out of 100`}
    >
      <svg viewBox="0 0 64 64" className="h-full w-full -rotate-90">
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          strokeWidth="6"
          className="stroke-secondary"
        />
        <circle
          cx="32"
          cy="32"
          r={radius}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className="stroke-primary transition-[stroke-dashoffset] duration-500"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-base font-bold tabular-nums">
        {score}
      </span>
    </div>
  );
}

/**
 * "Resume Arrow": the hero mini-game. The big brand arrow is the launcher and follows the
 * pointer. Job seekers shoot the skills a job wants and avoid resume mistakes; recruiters shoot
 * strong candidates onto the shortlist and avoid weak matches. Targets are real buttons, so it
 * also works with the keyboard; with reduced motion the targets stay still.
 */
export function ResumeArrowGame({ audience }: { audience: Audience }) {
  const [round, setRound] = useState(0);
  const targets = useMemo(() => buildTargets(audience, round), [audience, round]);
  const [hit, setHit] = useState<string[]>([]);
  const [missed, setMissed] = useState<string[]>([]);
  const [flash, setFlash] = useState<{ text: string; good: boolean; key: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const arenaRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLSpanElement>(null);
  const shotRef = useRef<HTMLSpanElement>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const bodies = useRef<Body[]>([]);
  const removed = useRef(new Set<string>());

  const goodTotal = targets.filter((t) => t.good).length;
  const score = Math.max(0, Math.round((hit.length / goodTotal) * 100) - missed.length * PENALTY);
  const won = hit.length === goodTotal;
  const job = audience === "seeker" ? SEEKER_JOBS[round % 3].label : RECRUIT_ROLES[round % 3].label;

  // New round whenever the audience or round changes.
  useEffect(() => {
    bodies.current = spawn(targets.length);
    removed.current = new Set();
    setHit([]);
    setMissed([]);
    setFlash(null);
    setBusy(false);
  }, [targets]);

  // Drift the targets around the arena and bounce them off the edges.
  useEffect(() => {
    const arena = arenaRef.current;
    if (!arena) return;
    const reduced = prefersReducedMotion();
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const width = arena.clientWidth;
      const height = arena.clientHeight;
      targets.forEach((target, index) => {
        const body = bodies.current[index];
        const node = nodes.current.get(target.id);
        if (!body || !node) return;
        if (!reduced && !removed.current.has(target.id)) {
          body.x += body.vx * dt;
          body.y += body.vy * dt;
          if (body.x < 0.36 || body.x > 0.9) body.vx *= -1;
          if (body.y < 0.12 || body.y > 0.88) body.vy *= -1;
          body.x = Math.min(0.9, Math.max(0.36, body.x));
          body.y = Math.min(0.88, Math.max(0.12, body.y));
        }
        node.style.transform = `translate(${body.x * width}px, ${body.y * height}px) translate(-50%, -50%)`;
      });
      // Keep targets from sitting on top of each other: push overlapping pairs apart.
      if (!reduced) {
        for (let i = 0; i < targets.length; i += 1) {
          for (let j = i + 1; j < targets.length; j += 1) {
            if (removed.current.has(targets[i].id) || removed.current.has(targets[j].id)) continue;
            const a = bodies.current[i];
            const b = bodies.current[j];
            if (!a || !b) continue;
            const dx = (b.x - a.x) * width;
            const dy = (b.y - a.y) * height;
            if (Math.abs(dx) < 110 && Math.abs(dy) < 38) {
              const push = 0.004;
              const sx = dx >= 0 ? 1 : -1;
              const sy = dy >= 0 ? 1 : -1;
              a.x -= sx * push;
              b.x += sx * push;
              a.y -= sy * push * 1.5;
              b.y += sy * push * 1.5;
              [a.vx, b.vx] = [b.vx, a.vx];
              [a.vy, b.vy] = [b.vy, a.vy];
            }
          }
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [targets]);

  // The launcher turns toward the pointer.
  useEffect(() => {
    const arena = arenaRef.current;
    const launcher = launcherRef.current;
    if (!arena || !launcher || prefersReducedMotion()) return;
    const aim = (event: PointerEvent) => {
      const box = arena.getBoundingClientRect();
      const dx = event.clientX - box.left - LAUNCHER.x * box.width;
      const dy = event.clientY - box.top - LAUNCHER.y * box.height;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      launcher.style.transform = `translate(-50%, -50%) rotate(${Math.max(-70, Math.min(70, angle)) - ARROW_TILT}deg)`;
    };
    arena.addEventListener("pointermove", aim);
    return () => arena.removeEventListener("pointermove", aim);
  }, []);

  const shoot = useCallback(
    (target: Target, index: number) => {
      const arena = arenaRef.current;
      const shot = shotRef.current;
      const body = bodies.current[index];
      if (!arena || !shot || !body || busy || removed.current.has(target.id)) return;
      setBusy(true);
      const width = arena.clientWidth;
      const height = arena.clientHeight;
      const x0 = LAUNCHER.x * width;
      const y0 = LAUNCHER.y * height;
      const x1 = body.x * width;
      const y1 = body.y * height;
      const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI - ARROW_TILT;
      if (launcherRef.current) {
        launcherRef.current.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
      }
      const finish = () => {
        removed.current.add(target.id);
        if (target.good) setHit((cur) => [...cur, target.label]);
        else setMissed((cur) => [...cur, target.label]);
        setFlash({
          text: target.good
            ? audience === "seeker"
              ? `+ ${target.label} added`
              : `${target.label.split(" ")[0]} shortlisted`
            : audience === "seeker"
              ? `${target.label}! −${PENALTY}`
              : `Weak match −${PENALTY}`,
          good: target.good,
          key: Date.now(),
        });
        setBusy(false);
      };
      const duration = prefersReducedMotion() ? 0 : 320;
      if (!duration || typeof shot.animate !== "function") {
        finish();
        return;
      }
      const at = (x: number, y: number) =>
        `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${angle}deg)`;
      const animation = shot.animate(
        [
          { transform: at(x0, y0), opacity: 1 },
          { transform: at(x1, y1), opacity: 1 },
        ],
        { duration, easing: "cubic-bezier(0.3, 0, 0.2, 1)" },
      );
      animation.onfinish = finish;
    },
    [audience, busy],
  );

  return (
    <div className="product-window w-full min-w-0 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-3 border-b border-border bg-secondary/60 px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-md bg-background px-3 py-1 text-center text-[0.7rem] text-muted-foreground">
          airesumehub.app/{audience === "seeker" ? "job-match" : "screening"}
        </span>
        <button
          type="button"
          onClick={() => setRound((r) => r + 1)}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
        >
          <RotateCcw className="h-3 w-3" /> Next role
        </button>
      </div>

      <div className="p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-primary">
              {audience === "seeker" ? "Skill match" : "Shortlist builder"} · {job}
            </p>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">
              {audience === "seeker"
                ? "Aim the arrow at the skills this role needs. Avoid the resume mistakes."
                : "Aim the arrow at the strongest candidates. Skip the weak matches."}
            </p>
          </div>
          <ScoreRing score={score} />
        </div>

        <div ref={arenaRef} className="game-arena relative mt-4 h-60 overflow-hidden rounded-xl">
          <span
            ref={launcherRef}
            aria-hidden="true"
            className="game-launcher absolute"
            style={{ left: `${LAUNCHER.x * 100}%`, top: `${LAUNCHER.y * 100}%` }}
          >
            <ArrowMark animateOnLoad={false} className="h-16 w-auto text-white" />
          </span>
          <span
            ref={shotRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 opacity-0"
          >
            <ArrowMark animateOnLoad={false} className="h-5 w-auto text-sky-300" />
          </span>

          {targets.map((target, index) => {
            const done = hit.includes(target.label) || missed.includes(target.label);
            return (
              <button
                key={`${round}-${target.id}`}
                ref={(node) => {
                  if (node) nodes.current.set(target.id, node);
                  else nodes.current.delete(target.id);
                }}
                type="button"
                disabled={done || won}
                onClick={() => shoot(target, index)}
                aria-label={`Shoot ${target.label}`}
                className={cn(
                  "game-target absolute left-0 top-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium",
                  done && hit.includes(target.label) && "is-hit",
                  done && missed.includes(target.label) && "is-miss",
                )}
              >
                {target.label}
              </button>
            );
          })}

          {flash && (
            <span
              key={flash.key}
              className={cn(
                "game-flash pointer-events-none absolute left-1/2 top-3 rounded-md px-3 py-1 text-xs font-semibold text-white",
                flash.good ? "bg-emerald-600" : "bg-rose-600",
              )}
            >
              {flash.text}
            </span>
          )}

          {won && (
            <div className="game-won absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
              <p className="text-2xl font-bold">
                {score === 100 ? "100% match" : `${score}% match`}
              </p>
              <p className="max-w-xs text-sm text-white/75">
                {missed.length > 0
                  ? `${missed.length} wrong ${missed.length === 1 ? "pick" : "picks"} cost ${missed.length * PENALTY} points. `
                  : ""}
                {audience === "seeker"
                  ? "The right skills and no mistakes. Build yours the same way."
                  : "The real screening ranks hundreds of resumes and explains every score."}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white"
                  onClick={() => setRound((r) => r + 1)}
                >
                  Next role
                </Button>
                <Button size="sm" variant="secondary" asChild>
                  <Link to="/signup">
                    {audience === "seeker" ? "Build my resume" : "Start screening"}
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex min-h-7 flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-muted-foreground">
            {audience === "seeker" ? "Added to resume:" : "Shortlisted:"}
          </span>
          {hit.length === 0 && <span className="text-muted-foreground">none yet</span>}
          {hit.map((label) => (
            <span
              key={label}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300"
            >
              <Check className="h-3 w-3" />
              {label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
