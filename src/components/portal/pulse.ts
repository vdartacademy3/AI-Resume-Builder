import { useEffect, useState } from "react";
import { portalApi } from "@/lib/portalApi";

export const NOTIFICATIONS_CHANGED = "notifications-changed";

/** Unread notification count and the platform announcement, refreshed every minute. */
export function usePortalPulse(enabled: boolean) {
  const [state, setState] = useState({ unread: 0, announcement: "" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const load = () =>
      portalApi
        .notifications({ unread: 1, page_size: 1 })
        .then((data) => {
          if (active) setState({ unread: data.unread, announcement: data.announcement ?? "" });
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [enabled]);
  return state;
}
