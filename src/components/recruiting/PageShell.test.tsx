import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  value: {
    isAuthenticated: true,
    isRecruiter: false,
    isCandidate: true,
    role: "candidate" as string | null,
    approved: true,
  },
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => auth.value }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

import { RoleGate } from "./PageShell";

describe("RoleGate", () => {
  beforeEach(() => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: false,
      isCandidate: true,
      role: "candidate",
      approved: true,
    };
  });

  it("asks anonymous visitors to sign in", () => {
    auth.value = {
      isAuthenticated: false,
      isRecruiter: false,
      isCandidate: false,
      role: null,
      approved: true,
    };
    render(
      <RoleGate require="recruiter">
        <p>secret</p>
      </RoleGate>,
    );
    expect(screen.getByText("Sign in to continue")).toBeInTheDocument();
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
  });

  it("blocks candidates from recruiter pages", () => {
    render(
      <RoleGate require="recruiter">
        <p>secret</p>
      </RoleGate>,
    );
    expect(screen.getByText("Recruiter access required")).toBeInTheDocument();
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
  });

  it("blocks recruiters from the candidate portal and sends them to their dashboard", () => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: true,
      isCandidate: false,
      role: "recruiter",
      approved: true,
    };
    render(
      <RoleGate require="candidate">
        <p>candidate page</p>
      </RoleGate>,
    );
    expect(screen.getByText("Candidate feature")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("keeps recruiters out of the admin portal", () => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: true,
      isCandidate: false,
      role: "recruiter",
      approved: true,
    };
    render(
      <RoleGate require="admin">
        <p>admin page</p>
      </RoleGate>,
    );
    expect(screen.getByText("Administrator access required")).toBeInTheDocument();
    expect(screen.queryByText("admin page")).not.toBeInTheDocument();
  });

  it("tells a recruiter waiting for approval why recruiter pages are locked", () => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: false,
      isCandidate: false,
      role: "recruiter",
      approved: false,
    };
    render(
      <RoleGate require="recruiter">
        <p>recruiter page</p>
      </RoleGate>,
    );
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
  });

  it("renders the page for a matching role and for any signed-in user", () => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: true,
      isCandidate: false,
      role: "admin",
      approved: true,
    };
    const { unmount } = render(
      <RoleGate require="recruiter">
        <p>recruiter page</p>
      </RoleGate>,
    );
    expect(screen.getByText("recruiter page")).toBeInTheDocument();
    unmount();
    render(
      <RoleGate require="authenticated">
        <p>assistant</p>
      </RoleGate>,
    );
    expect(screen.getByText("assistant")).toBeInTheDocument();
  });

  it("renders nothing while the role is still being confirmed", () => {
    auth.value = {
      isAuthenticated: true,
      isRecruiter: false,
      isCandidate: false,
      role: null,
      approved: true,
    };
    const { container } = render(
      <RoleGate require="recruiter">
        <p>secret</p>
      </RoleGate>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
