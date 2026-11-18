import { createFileRoute, redirect } from "@tanstack/react-router";

// The saved-resumes list lives on the Resume Builder page.
export const Route = createFileRoute("/saved-resumes")({
  beforeLoad: () => {
    throw redirect({ to: "/resume-builder", search: { resume: undefined }, hash: "saved-resumes" });
  },
});
