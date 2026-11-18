import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { KeyRound, Loader2, Save, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageShell, RoleGate } from "@/components/recruiting/PageShell";
import { PasswordField } from "@/components/auth/AuthShell";
import { useAuth } from "@/lib/auth";
import { getApiErrorMessage, updateAccount } from "@/lib/resumeApi";

export const Route = createFileRoute("/settings")({
  component: () => (
    <RoleGate require="authenticated">
      <SettingsPage />
    </RoleGate>
  ),
});

const ROLE_LABEL = { candidate: "Job seeker", recruiter: "Recruiter", admin: "Administrator" };

function SettingsPage() {
  const auth = useAuth();
  const [username, setUsername] = useState(auth.username ?? "");
  const [email, setEmail] = useState(auth.email ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [current, setCurrent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usernameChanged = username.trim() !== (auth.username ?? "");
  const emailChanged = email.trim().toLowerCase() !== (auth.email ?? "").toLowerCase();
  const needsCurrent = Boolean(password) || emailChanged;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password && password !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    if (!usernameChanged && !emailChanged && !password) {
      setError("Nothing to change.");
      return;
    }
    setSaving(true);
    try {
      const user = await updateAccount({
        username: usernameChanged ? username.trim() : "",
        email: emailChanged ? email.trim() : "",
        password,
        current_password: current,
      });
      auth.updateAccount(user.username, user.token, user.email, user.is_staff, user.role);
      setPassword("");
      setConfirm("");
      setCurrent("");
      toast.success("Account updated");
    } catch (problem) {
      setError(getApiErrorMessage(problem, "Could not update your account."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      eyebrow="Account"
      title="Settings"
      description="Your sign-in details and account information."
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <form onSubmit={save} className="toon space-y-5 p-5" noValidate>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <UserRound className="h-5 w-5 text-primary" /> Account details
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="s-username">Username</Label>
              <Input
                id="s-username"
                value={username}
                autoComplete="username"
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-email">Email</Label>
              <Input
                id="s-email"
                type="email"
                value={email}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <h2 className="flex items-center gap-2 pt-2 font-display text-lg font-bold">
            <KeyRound className="h-5 w-5 text-primary" /> Change password
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <PasswordField
              id="s-password"
              label="New password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
            />
            <PasswordField
              id="s-confirm"
              label="Confirm new password"
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
            />
          </div>

          {needsCurrent && (
            <div className="rounded-lg border border-border bg-secondary/40 p-4">
              <PasswordField
                id="s-current"
                label="Current password (required to change email or password)"
                value={current}
                onChange={setCurrent}
                autoComplete="current-password"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving || (needsCurrent && !current)}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />}
            Save changes
          </Button>
          {password && (
            <p className="text-xs text-muted-foreground">
              Changing your password signs this account out on other devices.
            </p>
          )}
        </form>

        <aside className="toon space-y-3 p-5 text-sm">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <ShieldCheck className="h-5 w-5 text-primary" /> Your access
          </h2>
          <p>
            Role:{" "}
            <strong>{ROLE_LABEL[(auth.role ?? "candidate") as keyof typeof ROLE_LABEL]}</strong>
            {auth.role === "recruiter" && !auth.approved && " (waiting for approval)"}
          </p>
          {auth.role === "candidate" && (
            <p className="text-muted-foreground">
              Control whether recruiters can see your email and phone number in{" "}
              <Link to="/profile" className="font-medium text-primary hover:underline">
                My Profile
              </Link>
              .
            </p>
          )}
          {auth.role === "admin" && (
            <p className="text-muted-foreground">
              Platform-wide options are in{" "}
              <Link to="/admin-settings" className="font-medium text-primary hover:underline">
                Platform Settings
              </Link>
              .
            </p>
          )}
          <p className="text-muted-foreground">
            Forgot your password? Use{" "}
            <Link to="/forgot-password" className="font-medium text-primary hover:underline">
              password reset
            </Link>
            .
          </p>
        </aside>
      </div>
    </PageShell>
  );
}
