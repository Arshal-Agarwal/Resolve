import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState("");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await requestPasswordReset(email, organizationSlug);
      setMessage("If an account matches those details, a password reset link has been sent.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The request could not be completed.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e18] px-4 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e1725] p-8">
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        <p className="mt-2 text-sm text-slate-400">
          Enter your work email and organization slug. We will not disclose whether an account
          exists.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 w-full rounded-lg border border-white/10 bg-[#080e18] px-3 py-3"
            />
          </label>
          <label className="block text-sm">
            Organization slug
            <input
              required
              value={organizationSlug}
              onChange={(event) => setOrganizationSlug(event.target.value)}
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
            disabled={loading}
            className="w-full rounded-lg bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60"
          >
            {loading ? "Submitting…" : "Send reset link"}
          </button>
        </form>
        <Link
          to="/login"
          search={{ redirect: "" }}
          className="mt-5 inline-block text-sm text-cyan-200 hover:text-cyan-100"
        >
          Back to sign in
        </Link>
      </section>
    </main>
  );
}
