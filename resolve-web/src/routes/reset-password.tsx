import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search["token"] === "string" ? search["token"] : "",
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  const { confirmPasswordReset } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await confirmPasswordReset(token, password);
      setMessage("Your password has been updated. Sign in with your new password.");
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "The reset link could not be used.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e18] px-4 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e1725] p-8">
        <h1 className="text-2xl font-semibold">Choose a new password</h1>
        {!token && (
          <p role="alert" className="mt-3 text-sm text-rose-200">
            The reset link is missing its token.
          </p>
        )}
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm">
            New password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 w-full rounded-lg border border-white/10 bg-[#080e18] px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Confirm password
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className="mt-2 w-full rounded-lg border border-white/10 bg-[#080e18] px-3 py-3"
            />
          </label>
          {message && (
            <p role="status" className="text-sm text-emerald-200">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-rose-200">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={loading || !token}
            className="w-full rounded-lg bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60"
          >
            {loading ? "Updating…" : "Update password"}
          </button>
        </form>
        {message && (
          <Link
            to="/login"
            search={{ redirect: "" }}
            className="mt-5 inline-block text-sm text-cyan-200"
          >
            Continue to sign in
          </Link>
        )}
      </section>
    </main>
  );
}
