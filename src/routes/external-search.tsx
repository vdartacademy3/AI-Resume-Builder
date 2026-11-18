import { createFileRoute, redirect } from "@tanstack/react-router";

/** Old address: external search now lives in Browse Candidates. */
export const Route = createFileRoute("/external-search")({
  beforeLoad: () => {
    throw redirect({ to: "/browse-candidates", search: { tab: "external" }, replace: true });
  },
});
