import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { AuthShell, PasswordField, StrengthMeter } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { confirmPasswordReset, getApiErrorMessage } from "@/lib/resumeApi";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>) => ({
    uid: typeof search.uid === "string" ? search.uid : "",
    token: typeof search.token === "string" ? search.token : "",
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { uid, token } = Route.useSearch();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [done, setDone] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const linkValid = Boolean(uid && token);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (password.length < 8) next.password = "Use at least 8 characters.";
    if (confirm !== password) next.confirm = "Passwords do not match.";
    setErrors(next);
    if (next.password || next.confirm) return;
    setLoading(true);
    try {
      setDone(await confirmPasswordReset(uid, token, password));
    } catch (err) {
      setErrors({ form: getApiErrorMessage(err, "Could not reset the password.") });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      headline="Choose a new password."
      intro="Pick something strong that you haven't used before. All other sessions will be signed out."
      steps={["Email", "Check inbox", "New password"]}
      progress={done ? 1 : 0.66 + (password.length >= 8 && confirm === password ? 0.34 : 0)}
    >
      {done ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
          <h2 className="text-2xl font-bold">Password updated</h2>
          <p className="text-sm text-muted-foreground">{done}</p>
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      ) : !linkValid ? (
        <div className="space-y-4 text-center">
          <h2 className="text-2xl font-bold">Invalid reset link</h2>
          <p className="text-sm text-muted-foreground">
            Open the link from your email again, or request a new one.
          </p>
          <Button asChild className="w-full">
            <Link to="/forgot-password">Request a new link</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div>
            <h2 className="text-2xl font-bold">Set a new password</h2>
          </div>
          {errors.form && (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errors.form}{" "}
              <Link to="/forgot-password" className="font-medium underline">
                Request a new link
              </Link>
            </p>
          )}
          <div>
            <PasswordField
              id="reset-password"
              label="New password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              error={errors.password}
              describedBy="reset-strength"
            />
            <StrengthMeter id="reset-strength" password={password} />
          </div>
          <PasswordField
            id="reset-confirm"
            label="Confirm password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            error={errors.confirm}
          />
          <Button type="submit" size="lg" className="w-full" disabled={loading} aria-busy={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? "Saving..." : "Update password"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
