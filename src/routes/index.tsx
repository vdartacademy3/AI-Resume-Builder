import { createFileRoute, Navigate } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { BrandLoader } from "@/components/brand/Logo";
import { useAuth } from "@/lib/auth";

const LandingPage = lazy(() =>
  import("@/components/landing/LandingPage").then((module) => ({ default: module.LandingPage })),
);

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => ({
    resume:
      typeof search.resume === "string" || typeof search.resume === "number"
        ? String(search.resume)
        : undefined,
  }),
  component: Home,
});

function Home() {
  const { isAuthenticated, isStaff } = useAuth();
  const { resume } = Route.useSearch();
  if (isAuthenticated) {
    // Old "open this resume" links pointed here; the Builder now has its own page.
    return resume ? (
      <Navigate to="/resume-builder" search={{ resume }} replace />
    ) : (
      <Navigate to="/dashboard" replace />
    );
  }
  return (
    <Suspense fallback={<BrandLoader />}>
      <LandingPage isStaff={isStaff} />
    </Suspense>
  );
}
