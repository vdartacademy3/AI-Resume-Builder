import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  auth: { role: "candidate" as string | null, approved: true },
  navigate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => state.auth }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => state.navigate }));

import { CommandPalette } from "./CommandPalette";
import { navFor } from "./nav";

describe("navFor", () => {
  it("gives each role only its own portal", () => {
    const paths = (role: string, approved = true) =>
      navFor(role, approved).flatMap((group) => group.items.map((item) => item.to));
    expect(paths("candidate")).toContain("/browse-jobs");
    expect(paths("candidate")).not.toContain("/post-job");
    expect(paths("candidate")).not.toContain("/admin-candidates");
    expect(paths("recruiter")).toContain("/pipeline");
    expect(paths("recruiter")).not.toContain("/browse-jobs");
    expect(paths("recruiter", false)).not.toContain("/post-job");
    expect(paths("admin")).toContain("/admin-settings");
  });
});

describe("CommandPalette", () => {
  beforeEach(() => {
    state.auth = { role: "candidate", approved: true };
    state.navigate.mockReset();
  });

  it("filters the role's pages and opens the chosen one with the keyboard", () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);
    const input = screen.getByRole("combobox", { name: "Search pages" });
    fireEvent.change(input, { target: { value: "applications" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: /My Applications/ })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(state.navigate).toHaveBeenCalledWith({ to: "/my-applications" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("never lists pages from another portal", () => {
    render(<CommandPalette open onOpenChange={() => undefined} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Search pages" }), {
      target: { value: "manage" },
    });
    expect(screen.getByText("No matching page.")).toBeInTheDocument();
  });
});
