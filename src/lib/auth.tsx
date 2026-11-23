import React, { createContext, useContext, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import {
  getApiErrorMessage,
  getCurrentUser,
  logoutApi,
  type Organization,
  type UserRole,
} from "@/lib/resumeApi";

/** An account signed in on this browser. Lets people switch without typing the password again. */
export interface SavedAccount {
  username: string;
  email: string | null;
  token: string;
  role: UserRole;
  isStaff: boolean;
  loginAt: string;
}

interface AuthContextValue {
  token: string | null;
  username: string | null;
  email: string | null;
  loginAt: string | null;
  isStaff: boolean;
  role: UserRole | null;
  /** False while a recruiter waits for administrator approval. */
  approved: boolean;
  /** True for approved recruiters and administrators. */
  isRecruiter: boolean;
  /** Recruiters: their company workspace. */
  organization: Organization | null;
  isCandidate: boolean;
  login: (
    username: string,
    token: string,
    email?: string,
    isStaff?: boolean,
    role?: UserRole,
  ) => void;
  updateAccount: (
    username: string,
    token: string,
    email?: string,
    isStaff?: boolean,
    role?: UserRole,
  ) => void;
  /** Signs out the current account and switches to another saved one, if any. */
  logout: () => Promise<void>;
  /** Signs out every account saved on this browser. */
  logoutAll: () => Promise<void>;
  /** All accounts signed in on this browser, the current one included. */
  accounts: SavedAccount[];
  switchAccount: (username: string) => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STORAGE_KEYS = [
  "token",
  "username",
  "email",
  "loginAt",
  "role",
  "approved",
  "organization",
] as const;
const ACCOUNTS_KEY = "accounts";

function readAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(ACCOUNTS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedAccount =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedAccount).username === "string" &&
        typeof (item as SavedAccount).token === "string",
    );
  } catch {
    return [];
  }
}

function writeAccounts(accounts: SavedAccount[]) {
  try {
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Storage can be unavailable (private mode); switching then simply is not remembered.
  }
}

/** Accounts saved before multi-account support only had the single current session. */
function initialAccounts(): SavedAccount[] {
  const saved = readAccounts();
  const token = readStoredValue("token");
  const username = readStoredValue("username");
  if (token && username && !saved.some((account) => account.username === username)) {
    const migrated: SavedAccount = {
      username,
      token,
      email: readStoredValue("email"),
      role: readStoredRole() ?? "candidate",
      isStaff: readStoredRole() === "admin",
      loginAt: readStoredValue("loginAt") ?? new Date().toISOString(),
    };
    const next = [...saved, migrated];
    writeAccounts(next);
    return next;
  }
  return saved;
}

function readStoredValue(key: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readStoredRole(): UserRole | null {
  const value = readStoredValue("role");
  return value === "candidate" || value === "recruiter" || value === "admin" ? value : null;
}

function clearStorage() {
  for (const key of STORAGE_KEYS) window.localStorage.removeItem(key);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readStoredValue("token"));
  const [username, setUsername] = useState<string | null>(() => readStoredValue("username"));
  const [email, setEmail] = useState<string | null>(() => readStoredValue("email"));
  const [loginAt, setLoginAt] = useState<string | null>(() => readStoredValue("loginAt"));
  const [isStaff, setIsStaff] = useState(false);
  const [role, setRole] = useState<UserRole | null>(readStoredRole);
  const [accounts, setAccounts] = useState<SavedAccount[]>(initialAccounts);
  const [approved, setApproved] = useState(() => readStoredValue("approved") !== "false");
  const [organization, setOrganization] = useState<Organization | null>(() => {
    try {
      const stored = readStoredValue("organization");
      return stored ? (JSON.parse(stored) as Organization) : null;
    } catch {
      return null;
    }
  });

  const saveAccounts = (next: SavedAccount[]) => {
    writeAccounts(next);
    setAccounts(next);
  };

  useEffect(() => {
    if (!token) return;

    let active = true;
    getCurrentUser()
      .then((user) => {
        if (!active) return;
        setUsername(user.username);
        setEmail(user.email);
        setIsStaff(user.is_staff);
        const resolved = user.role ?? (user.is_staff ? "admin" : "candidate");
        setRole(resolved);
        window.localStorage.setItem("role", resolved);
        const isApproved = user.approved !== false;
        setApproved(isApproved);
        window.localStorage.setItem("approved", String(isApproved));
        setOrganization(user.organization ?? null);
        try {
          if (user.organization) {
            window.localStorage.setItem("organization", JSON.stringify(user.organization));
          } else {
            window.localStorage.removeItem("organization");
          }
        } catch {
          // Storage can be unavailable; the organisation is fetched again next time.
        }
        setAccounts((current) => {
          const next = current.map((account) =>
            account.token === token
              ? {
                  ...account,
                  username: user.username,
                  email: user.email,
                  role: resolved,
                  isStaff: user.is_staff,
                }
              : account,
          );
          writeAccounts(next);
          return next;
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          setAccounts((current) => {
            const next = current.filter((account) => account.token !== token);
            writeAccounts(next);
            return next;
          });
          clearStorage();
          setToken(null);
          setUsername(null);
          setEmail(null);
          setLoginAt(null);
          setIsStaff(false);
          setRole(null);
          setOrganization(null);
          return;
        }
        toast.error(
          getApiErrorMessage(error, "Could not verify the saved session. Check your connection."),
        );
      });

    return () => {
      active = false;
    };
  }, [token]);

  const storeIdentity = (
    u: string,
    t: string,
    e: string,
    staff: boolean,
    userRole: UserRole | undefined,
  ) => {
    localStorage.setItem("token", t);
    localStorage.setItem("username", u);
    if (e) localStorage.setItem("email", e);
    else localStorage.removeItem("email");
    const resolvedRole = userRole ?? (staff ? "admin" : "candidate");
    localStorage.setItem("role", resolvedRole);
    setToken(t);
    setUsername(u);
    setEmail(e || null);
    setIsStaff(staff);
    setRole(resolvedRole);
  };

  const login = (u: string, t: string, e = "", staff = false, userRole?: UserRole) => {
    const started = new Date().toISOString();
    localStorage.setItem("loginAt", started);
    setLoginAt(started);
    storeIdentity(u, t, e, staff, userRole);
    const entry: SavedAccount = {
      username: u,
      token: t,
      email: e || null,
      role: userRole ?? (staff ? "admin" : "candidate"),
      isStaff: staff,
      loginAt: started,
    };
    saveAccounts([...readAccounts().filter((account) => account.username !== u), entry]);
  };

  const updateAccount = (u: string, t: string, e = "", staff = isStaff, userRole?: UserRole) => {
    const previous = username;
    storeIdentity(u, t, e, staff, userRole ?? role ?? undefined);
    saveAccounts(
      readAccounts().map((account) =>
        account.username === previous
          ? {
              ...account,
              username: u,
              token: t,
              email: e || null,
              isStaff: staff,
              role: userRole ?? account.role,
            }
          : account,
      ),
    );
  };

  const activate = (account: SavedAccount) => {
    localStorage.setItem("loginAt", account.loginAt);
    storeIdentity(
      account.username,
      account.token,
      account.email ?? "",
      account.isStaff,
      account.role,
    );
    setLoginAt(account.loginAt);
  };

  const clearSession = () => {
    clearStorage();
    setToken(null);
    setUsername(null);
    setEmail(null);
    setLoginAt(null);
    setIsStaff(false);
    setRole(null);
    setOrganization(null);
  };

  const switchAccount = (name: string) => {
    const account = readAccounts().find((item) => item.username === name);
    if (!account || account.username === username) return;
    activate(account);
    // Reload so every page refetches its data as the newly selected account.
    window.location.href = account.role === "recruiter" ? "/talent-pool" : "/";
  };

  const logout = async () => {
    await logoutApi();
    const remaining = readAccounts().filter((account) => account.token !== token);
    saveAccounts(remaining);
    if (remaining.length > 0) {
      activate(remaining[remaining.length - 1]);
    } else {
      clearSession();
    }
    window.location.href = "/";
  };

  const logoutAll = async () => {
    const all = readAccounts();
    // Revoke every saved session on the server; one failure must not block the rest.
    for (const account of all) {
      localStorage.setItem("token", account.token);
      try {
        await logoutApi();
      } catch {
        // The token may already be expired or the server unreachable.
      }
    }
    saveAccounts([]);
    clearSession();
    window.location.href = "/";
  };

  return (
    <AuthContext.Provider
      value={{
        token,
        username,
        email,
        loginAt,
        isStaff,
        role,
        approved,
        isRecruiter: role === "admin" || (role === "recruiter" && approved),
        organization,
        isCandidate: role === "candidate",
        login,
        updateAccount,
        logout,
        logoutAll,
        accounts,
        switchAccount,
        isAuthenticated: !!token,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
