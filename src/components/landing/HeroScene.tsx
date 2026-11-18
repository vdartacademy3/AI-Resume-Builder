import { Check, FileText, Mail, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { prefersReducedMotion } from "@/components/brand/arrowCanvas";
import { ArrowMark } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";

type Audience = "seeker" | "recruiter";

/** A floating piece of the scene; `depth` sets how far it drifts with the pointer. */
function Float({
  depth,
  className,
  delay = "0s",
  children,
}: {
  depth: number;
  className: string;
  delay?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn("scene-float absolute", className)}
      style={{ "--depth": `${depth}px`, animationDelay: delay } as React.CSSProperties}
    >
      {children}
    </div>
  );
}

function Donut({ value }: { value: number }) {
  return (
    <div
      className="relative h-20 w-20 rounded-full"
      style={{
        background: `conic-gradient(var(--deco-1) 0 ${value * 0.45}%, var(--deco-2) ${value * 0.45}% ${value * 0.8}%, #93c5fd ${value * 0.8}% ${value}%, #e5ecf8 ${value}% 100%)`,
      }}
    >
      <div className="absolute inset-[22%] flex items-center justify-center rounded-full bg-white text-lg font-extrabold text-[var(--hero-ink)]">
        {value}
      </div>
    </div>
  );
}

/**
 * Hero illustration in the style of the reference designs: a big gradient circle, the brand
 * arrow flying like a rocket with a light trail, and floating product cards. Everything drifts
 * with the pointer; click the arrow to launch it. Purely decorative (aria-hidden), except the
 * launch button.
 */
export function HeroScene({ audience }: { audience: Audience }) {
  const ref = useRef<HTMLDivElement>(null);
  const [launching, setLaunching] = useState(false);
  const [score, setScore] = useState(0);
  const target = audience === "seeker" ? 91 : 86;

  useEffect(() => {
    if (prefersReducedMotion()) {
      setScore(target);
      return;
    }
    setScore(0);
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 1200);
      setScore(Math.round(target * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  useEffect(() => {
    const node = ref.current;
    const host = node?.closest("section");
    if (!node || !host || prefersReducedMotion()) return;
    let raf = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const box = host.getBoundingClientRect();
        node.style.setProperty(
          "--px",
          (((event.clientX - box.left) / box.width) * 2 - 1).toFixed(3),
        );
        node.style.setProperty(
          "--py",
          (((event.clientY - box.top) / box.height) * 2 - 1).toFixed(3),
        );
      });
    };
    host.addEventListener("pointermove", move);
    return () => {
      cancelAnimationFrame(raf);
      host.removeEventListener("pointermove", move);
    };
  }, []);

  const launch = () => {
    if (launching || prefersReducedMotion()) return;
    setLaunching(true);
    window.setTimeout(() => setLaunching(false), 1600);
  };

  return (
    <div
      ref={ref}
      className="hero-scene relative mx-auto aspect-square w-[84%] max-w-[34rem] sm:w-full"
    >
      <div className="scene-circle absolute inset-[8%] rounded-full" aria-hidden="true" />
      <div className="scene-ring absolute inset-[2%] rounded-full" aria-hidden="true" />

      {/* the logo, flying like a rocket */}
      <button
        type="button"
        onClick={launch}
        aria-label="Launch the arrow"
        title="Click to launch"
        className={cn("scene-rocket absolute left-1/2 top-1/2", launching && "is-launching")}
      >
        <span className="scene-trail" aria-hidden="true" />
        <ArrowMark animateOnLoad={false} className="relative h-24 w-auto text-white sm:h-28" />
      </button>

      <div aria-hidden="true">
        {audience === "seeker" ? (
          <>
            <Float depth={26} className="left-[-2%] top-[14%] w-44" delay="0s">
              <div className="scene-card p-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--brand-strong)] text-xs font-bold text-white">
                    JE
                  </span>
                  <div>
                    <p className="text-xs font-bold text-[var(--hero-ink)]">Jordan Example</p>
                    <p className="text-[0.6rem] text-slate-500">Data Analyst</p>
                  </div>
                </div>
                <div className="mt-2 space-y-1">
                  {[100, 82, 92].map((w) => (
                    <div
                      key={w}
                      className="h-1.5 rounded-full bg-slate-200"
                      style={{ width: `${w}%` }}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {["SQL", "Python", "Tableau"].map((s) => (
                    <span
                      key={s}
                      className="rounded-full bg-blue-100 px-2 py-0.5 text-[0.6rem] font-semibold text-blue-800"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            </Float>
            <Float depth={40} className="right-[-1%] top-[6%]" delay="0.6s">
              <div className="scene-card flex items-center gap-3 p-3">
                <Donut value={score} />
                <div>
                  <p className="text-[0.6rem] font-semibold uppercase tracking-widest text-slate-500">
                    ATS score
                  </p>
                  <p className="text-sm font-extrabold text-[var(--hero-ink)]">Ready to send</p>
                </div>
              </div>
            </Float>
            <Float depth={34} className="bottom-[10%] left-[4%]" delay="1.2s">
              <div className="scene-bubble flex items-center gap-2 px-3 py-2 text-xs font-semibold">
                <Sparkles className="h-4 w-4 text-[var(--brand-strong)]" />
                Summary improved
              </div>
            </Float>
            <Float depth={22} className="bottom-[16%] right-[2%]" delay="0.9s">
              <div className="scene-pill flex items-center gap-2 px-3 py-2 text-xs font-bold">
                <FileText className="h-4 w-4" /> PDF ready <Check className="h-4 w-4" />
              </div>
            </Float>
          </>
        ) : (
          <>
            <Float depth={26} className="left-[-3%] top-[12%] w-48" delay="0s">
              <div className="scene-card space-y-1.5 p-3">
                <p className="text-[0.6rem] font-semibold uppercase tracking-widest text-slate-500">
                  Ranked candidates
                </p>
                {[
                  ["Asha", 92, "var(--deco-1)"],
                  ["Divya", 86, "var(--deco-2)"],
                  ["Meera", 78, "#93c5fd"],
                ].map(([name, value, color]) => (
                  <div
                    key={name as string}
                    className="flex items-center gap-2 text-[0.65rem] font-semibold text-[var(--hero-ink)]"
                  >
                    <span className="w-9">{name}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${value}%`, background: color as string }}
                      />
                    </span>
                    <span className="w-5 text-right">{value}</span>
                  </div>
                ))}
              </div>
            </Float>
            <Float depth={40} className="right-[-2%] top-[5%]" delay="0.6s">
              <div className="scene-card flex items-end gap-1.5 p-3">
                {[44, 70, 56, 88, 64].map((h, i) => (
                  <span
                    key={h}
                    className="w-4 rounded-t-md"
                    style={{
                      height: `${h * 0.7}px`,
                      background: [
                        "var(--deco-1)",
                        "var(--deco-2)",
                        "#1d4ed8",
                        "#93c5fd",
                        "#0040c1",
                      ][i],
                    }}
                  />
                ))}
                <div className="ml-2">
                  <p className="text-[0.6rem] font-semibold uppercase tracking-widest text-slate-500">
                    Top match
                  </p>
                  <p className="text-lg font-extrabold text-[var(--hero-ink)]">{score}%</p>
                </div>
              </div>
            </Float>
            <Float depth={34} className="bottom-[10%] left-[4%]" delay="1.2s">
              <div className="scene-bubble flex items-center gap-2 px-3 py-2 text-xs font-semibold">
                <Mail className="h-4 w-4 text-[var(--brand-strong)]" />3 interview emails ready
              </div>
            </Float>
            <Float depth={22} className="bottom-[16%] right-[2%]" delay="0.9s">
              <div className="scene-pill flex items-center gap-2 px-3 py-2 text-xs font-bold">
                <Check className="h-4 w-4" /> Shortlist ready
              </div>
            </Float>
          </>
        )}
      </div>
    </div>
  );
}

/** Scattered outline triangles, dots and circles behind the hero, as in the references. */
export function HeroDecor() {
  const tri = (cls: string, color: string, delay: string) => (
    <svg
      viewBox="0 0 20 20"
      className={cn("decor-float absolute h-4 w-4", cls)}
      style={{ animationDelay: delay }}
      fill="none"
      stroke={color}
      strokeWidth="2.4"
      strokeLinejoin="round"
    >
      <path d="M4 3 17 10 4 17Z" />
    </svg>
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10" />
      <div className="absolute -bottom-20 left-[38%] h-40 w-40 rounded-full bg-sky-300/20" />
      <div className="hidden lg:block">
        {tri("left-[46%] top-[12%]", "#ffffff", "0s")}
        {tri("left-[2%] top-[93%]", "var(--deco-1)", "1s")}
        {tri("right-[6%] top-[42%]", "var(--deco-2)", "2s")}
        {tri("left-[44%] bottom-[5%]", "#93c5fd", "1.5s")}
        {tri("right-[38%] top-[6%]", "var(--deco-1)", "0.5s")}
        <div className="decor-dots absolute right-[30%] top-[8%] h-10 w-32" />
        <div className="decor-dots absolute bottom-[8%] right-[8%] h-24 w-10" />
        <span className="absolute left-[44%] top-[4%] h-2.5 w-2.5 rounded-full bg-[#93c5fd]" />
        <span className="absolute right-[12%] bottom-[30%] h-3 w-3 rounded-full bg-[var(--deco-2)]" />
        <span className="absolute left-[52%] bottom-[30%] h-2 w-2 rounded-full bg-[var(--deco-1)]" />
      </div>
    </div>
  );
}
