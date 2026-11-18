import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Bell, CheckCheck, Circle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { EmptyState } from "@/components/recruiting/widgets";
import { NOTIFICATIONS_CHANGED } from "@/components/portal/pulse";
import { ErrorNote, LoadingRows, Pager } from "@/components/portal/ui";
import { relativeTime, useLoad } from "@/components/portal/hooks";
import { portalApi, type Notification } from "@/lib/portalApi";
import { getApiErrorMessage } from "@/lib/resumeApi";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/notifications")({
  component: () => (
    <RoleGate require="authenticated">
      <Notifications />
    </RoleGate>
  ),
});

const changed = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));

function Notifications() {
  const navigate = useNavigate();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const { data, setData, error, loading, reload } = useLoad(
    () => portalApi.notifications({ unread: unreadOnly ? 1 : undefined, page }),
    [unreadOnly, page],
  );

  const open = async (item: Notification) => {
    if (!item.is_read) {
      try {
        await portalApi.markRead(item.id);
        changed();
      } catch {
        // Opening the link matters more than the read flag.
      }
    }
    if (item.link) {
      const [path, query = ""] = item.link.split("?");
      void navigate({ to: path, search: Object.fromEntries(new URLSearchParams(query)) });
    } else {
      void reload();
    }
  };

  const remove = async (item: Notification) => {
    try {
      await portalApi.deleteNotification(item.id);
      if (data)
        setData({
          ...data,
          results: data.results.filter((n) => n.id !== item.id),
          count: data.count - 1,
        });
      changed();
    } catch (problem) {
      toast.error(getApiErrorMessage(problem, "Could not delete."));
    }
  };

  return (
    <PageShell
      eyebrow="Account"
      title="Notifications"
      description="Application updates, interview invitations and platform messages."
      actions={
        <>
          <Button
            variant="outline"
            aria-pressed={unreadOnly}
            onClick={() => {
              setPage(1);
              setUnreadOnly((value) => !value);
            }}
          >
            {unreadOnly ? "Show all" : "Unread only"}
          </Button>
          <Button
            disabled={!data?.unread}
            onClick={async () => {
              await portalApi.markAllRead();
              changed();
              void reload();
            }}
          >
            <CheckCheck /> Mark all as read
          </Button>
        </>
      }
    >
      {error && <ErrorNote message={error} onRetry={() => void reload()} />}
      {loading && !data ? (
        <LoadingRows />
      ) : data && data.results.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title={unreadOnly ? "No unread notifications" : "No notifications yet"}
          message="You will be notified here about applications, interviews and account changes."
        />
      ) : (
        data && (
          <>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {data.results.map((item) => (
                <li
                  key={item.id}
                  className={cn("flex items-start gap-3 p-4", !item.is_read && "bg-primary/5")}
                >
                  <Circle
                    className={cn(
                      "mt-1.5 h-2.5 w-2.5 shrink-0",
                      item.is_read ? "text-transparent" : "fill-primary text-primary",
                    )}
                    aria-label={item.is_read ? undefined : "Unread"}
                  />
                  <button
                    type="button"
                    onClick={() => void open(item)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className={cn("text-sm", !item.is_read && "font-semibold")}>{item.title}</p>
                    {item.message && (
                      <p className="text-sm text-muted-foreground">{item.message}</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {relativeTime(item.created_at)}
                    </p>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Delete notification"
                    onClick={() => void remove(item)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
            <Pager page={page} count={data.count} onPage={setPage} />
          </>
        )
      )}
    </PageShell>
  );
}
