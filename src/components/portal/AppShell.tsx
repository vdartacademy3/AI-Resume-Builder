import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Megaphone, Search } from "lucide-react";
import { CommandPalette } from "./CommandPalette";
import { useAuth } from "@/lib/auth";
import { usePortalPulse } from "./pulse";
import { cn } from "@/lib/utils";
import { navFor, PORTAL_LABEL, type NavGroup } from "./nav";

export function SidebarNav({
  groups,
  unread,
  onNavigate,
}: {
  groups: NavGroup[];
  unread: number;
  onNavigate?: () => void;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav aria-label="Portal" className="space-y-5">
      {groups.map((group, index) => (
        <div key={group.label ?? index}>
          {group.label && (
            <p className="mb-1.5 px-3 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              {group.label}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = pathname === item.to;
              return (
                <li key={`${group.label}-${item.to}`}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.badge === "notifications" && unread > 0 && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 text-[0.65rem] font-bold tabular-nums",
                          active ? "bg-white/25" : "bg-primary text-primary-foreground",
                        )}
                        aria-label={`${unread} unread`}
                      >
                        {unread > 99 ? "99+" : unread}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Pages that never show the portal sidebar (landing page and sign-in flows). */
const PUBLIC_PATHS = new Set(["/", "/login", "/signup", "/forgot-password", "/reset-password"]);

/** Wraps the routed page in the portal layout when someone is signed in. */
export function PortalFrame({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (PUBLIC_PATHS.has(pathname)) return <>{children}</>;
  return <AppShell>{children}</AppShell>;
}

/**
 * Layout for every signed-in page: a role-specific sidebar on large screens (the top bar's
 * menu shows the same items on small screens), the platform announcement and the page itself.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { isAuthenticated, role, approved, organization } = useAuth();
  const { unread, announcement } = usePortalPulse(isAuthenticated);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    if (!isAuthenticated) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAuthenticated]);
  if (!isAuthenticated) return <>{children}</>;
  const groups = navFor(role, approved);
  return (
    <div className="mx-auto flex w-full max-w-[1500px]">
      <aside className="no-print sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 overflow-y-auto border-r border-border px-3 py-6 lg:block">
        <p className="mb-4 px-3 font-display text-xs font-bold uppercase tracking-[0.18em] text-primary">
          {PORTAL_LABEL[role ?? "candidate"]}
          {role === "recruiter" && organization && (
            <span className="mt-1 block truncate font-sans text-[0.7rem] font-semibold normal-case tracking-normal text-muted-foreground">
              {organization.name} workspace
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="mb-5 flex w-full items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="flex-1 text-left">Go to…</span>
          <kbd className="rounded border border-border px-1.5 text-[0.65rem]">Ctrl K</kbd>
        </button>
        <SidebarNav groups={groups} unread={unread} />
      </aside>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <div className="min-w-0 flex-1">
        {announcement && (
          <div className="no-print flex items-center gap-2 border-b border-border bg-primary/5 px-4 py-2.5 text-sm sm:px-6">
            <Megaphone className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{announcement}</span>
          </div>
        )}
        {role === "recruiter" && !approved && (
          <div className="no-print border-b border-border bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900 sm:px-6 dark:text-amber-200">
            Your recruiter account is waiting for administrator approval. You will be notified when
            recruiter tools are unlocked.
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
