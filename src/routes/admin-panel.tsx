import { createFileRoute, redirect } from "@tanstack/react-router";

// The old single-page Admin Panel is now the Admin Portal (sidebar under Dashboard).
export const Route = createFileRoute("/admin-panel")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});
