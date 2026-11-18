import { Outlet, Link, createRootRoute, HeadContent } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import { SiteNav } from "@/components/layout/SiteNav";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { PortalFrame } from "@/components/portal/AppShell";
import { ArrowMark } from "@/components/brand/Logo";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="hero-brand relative flex min-h-[70vh] items-center justify-center overflow-hidden px-4 text-white">
      <div className="relative max-w-md text-center">
        <ArrowMark animateOnLoad className="mx-auto h-16 w-auto text-white" />
        <h1 className="mt-6 font-display text-7xl font-extrabold">404</h1>
        <h2 className="mt-2 text-xl font-semibold">This page missed the target</h2>
        <p className="mt-2 text-sm text-white/80">
          The page you are looking for does not exist or has moved.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            to="/dashboard"
            className="inline-flex items-center justify-center rounded-full bg-white px-5 py-2 text-sm font-semibold text-[var(--brand-strong)] transition hover:brightness-105"
          >
            Go to my dashboard
          </Link>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full border border-white/40 px-5 py-2 text-sm font-semibold transition hover:bg-white hover:text-[var(--brand-strong)]"
          >
            Home page
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "AI RESUME HUB" },
      {
        name: "description",
        content:
          "Create polished resumes for school, college, internships, and jobs with clean templates, guided writing, and instant preview.",
      },
      { name: "author", content: "AI RESUME HUB" },
      { property: "og:title", content: "AI RESUME HUB" },
      {
        property: "og:description",
        content:
          "Create polished resumes for school, college, internships, and jobs with clean templates, guided writing, and instant preview.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "AI RESUME HUB" },
      {
        name: "twitter:description",
        content:
          "Create polished resumes for school, college, internships, and jobs with clean templates, guided writing, and instant preview.",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootComponent() {
  return (
    <>
      <HeadContent />
      <ThemeProvider>
        <AuthProvider>
          <div className="flex min-h-screen flex-col">
            <SiteNav />
            <div className="flex-1">
              <PortalFrame>
                <Outlet />
              </PortalFrame>
            </div>
            <SiteFooter />
            <Toaster />
          </div>
        </AuthProvider>
      </ThemeProvider>
    </>
  );
}
