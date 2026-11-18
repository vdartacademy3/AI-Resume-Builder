import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { ArrowMark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

interface PageShellProps {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** Page layout shared by the recruiting and candidate screens (matches the Builder dashboard). */
export function PageShell({ eyebrow, title, description, actions, children }: PageShellProps) {
  return (
    <div className="hero-glow min-h-screen overflow-x-clip">
      <section className="border-b border-border bg-secondary/40">
        <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-4 py-8 sm:px-6">
          <div className="min-w-0">
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-primary">
              {eyebrow}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
          </div>
          {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
        </div>
      </section>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}

type Requirement = "recruiter" | "candidate" | "admin" | "authenticated";

/** Shows a sign-in or access message instead of the page when the role does not match. */
export function RoleGate({ require, children }: { require: Requirement; children: ReactNode }) {
  const { isAuthenticated, isRecruiter, isCandidate, role, approved } = useAuth();

  if (!isAuthenticated) {
    return (
      <GateCard
        title="Sign in to continue"
        message="This page is available after you sign in."
        action={
          <>
            <Button asChild>
              <Link to="/login">Sign in</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/signup">Create account</Link>
            </Button>
          </>
        }
      />
    );
  }
  // The role is confirmed by the server shortly after the page loads.
  if (role === null) return null;
  const allowed =
    require === "authenticated" ||
    (require === "recruiter" && isRecruiter) ||
    (require === "candidate" && isCandidate) ||
    (require === "admin" && role === "admin");
  if (allowed) return <>{children}</>;
  return (
    <GateCard
      title={
        require === "admin"
          ? "Administrator access required"
          : require === "recruiter"
            ? role === "recruiter" && !approved
              ? "Waiting for approval"
              : "Recruiter access required"
            : "Candidate feature"
      }
      message={
        require === "admin"
          ? "This page is part of the Admin Portal."
          : require === "recruiter"
            ? role === "recruiter" && !approved
              ? "Your recruiter account is waiting for administrator approval. You will be notified when recruiter tools are unlocked."
              : "This page is part of the Recruiter Portal. Ask an administrator to grant recruiter access to your account."
            : "This page is part of the Candidate Portal. Recruiters can review candidates from Browse Candidates."
      }
      action={
        <Button asChild>
          <Link to="/dashboard">Back to dashboard</Link>
        </Button>
      }
    />
  );
}

function GateCard({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action: ReactNode;
}) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="toon max-w-md p-6 text-center">
        <div className="mx-auto mb-4 flex justify-center">
          <span className="toon-icon">
            <Lock className="h-5 w-5" />
          </span>
        </div>
        <h1 className="font-display text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <div className="mt-5 flex justify-center gap-3">{action}</div>
        <ArrowMark className="mx-auto mt-6 h-5 w-auto text-brand" />
      </div>
    </div>
  );
}
