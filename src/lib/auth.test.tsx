import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/resumeApi", () => ({
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
  getCurrentUser: vi.fn().mockResolvedValue({
    username: "saved-user",
    email: "saved@example.com",
    is_staff: false,
    role: "recruiter",
  }),
  logoutApi: vi.fn(),
}));

import { getCurrentUser } from "@/lib/resumeApi";
import { AuthProvider, useAuth } from "./auth";

function AuthStatus() {
  const { isAuthenticated, username, role, isRecruiter } = useAuth();
  return (
    <p>
      {isAuthenticated ? `authenticated:${username}` : "signed out"}
      {` role:${role ?? "none"} recruiter:${isRecruiter}`}
    </p>
  );
}

describe("AuthProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("uses the saved token and username on the first render", () => {
    window.localStorage.setItem("token", "saved-token");
    window.localStorage.setItem("username", "saved-user");

    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    );

    expect(screen.getByText(/authenticated:saved-user/)).toBeInTheDocument();
  });

  it("takes the role from the server and grants recruiter access", async () => {
    window.localStorage.setItem("token", "saved-token");
    window.localStorage.setItem("role", "candidate");

    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    );

    await waitFor(() =>
      expect(screen.getByText(/role:recruiter recruiter:true/)).toBeInTheDocument(),
    );
    expect(window.localStorage.getItem("role")).toBe("recruiter");
  });
});

function AccountSwitcher() {
  const { accounts, username, login, switchAccount } = useAuth();
  return (
    <div>
      <p>current:{username ?? "none"}</p>
      <p>saved:{accounts.map((account) => account.username).join(",")}</p>
      <button
        type="button"
        onClick={() => login("first", "token-1", "a@example.com", false, "candidate")}
      >
        login first
      </button>
      <button
        type="button"
        onClick={() => login("second", "token-2", "b@example.com", false, "recruiter")}
      >
        login second
      </button>
      <button type="button" onClick={() => switchAccount("first")}>
        switch first
      </button>
    </div>
  );
}

describe("multiple accounts", () => {
  beforeEach(() => {
    window.localStorage.clear();
    const users: Record<string, { username: string; role: "candidate" | "recruiter" }> = {
      "token-1": { username: "first", role: "candidate" },
      "token-2": { username: "second", role: "recruiter" },
      "old-token": { username: "old-user", role: "candidate" },
    };
    vi.mocked(getCurrentUser).mockImplementation(async () => {
      const user = users[window.localStorage.getItem("token") ?? ""];
      return { ...user, email: `${user.username}@example.com`, is_staff: false } as Awaited<
        ReturnType<typeof getCurrentUser>
      >;
    });
  });

  it("keeps every signed-in account and switches between them", async () => {
    const { getByRole } = render(
      <AuthProvider>
        <AccountSwitcher />
      </AuthProvider>,
    );

    getByRole("button", { name: "login first" }).click();
    getByRole("button", { name: "login second" }).click();
    await waitFor(() => expect(screen.getByText("saved:first,second")).toBeInTheDocument());
    expect(screen.getByText("current:second")).toBeInTheDocument();

    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...window.location,
        set href(value: string) {
          assign(value);
        },
      },
    });
    getByRole("button", { name: "switch first" }).click();
    await waitFor(() => expect(window.localStorage.getItem("token")).toBe("token-1"));
    expect(window.localStorage.getItem("username")).toBe("first");
    expect(assign).toHaveBeenCalledWith("/");
  });

  it("adopts a session saved before multi-account support", () => {
    window.localStorage.setItem("token", "old-token");
    window.localStorage.setItem("username", "old-user");
    render(
      <AuthProvider>
        <AccountSwitcher />
      </AuthProvider>,
    );
    expect(screen.getByText("saved:old-user")).toBeInTheDocument();
  });
});
