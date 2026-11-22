import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { DEMO_CREDENTIALS } from "@/lib/demo-auth-config";
import { safeInternalRedirect, useDemoAuth } from "@/lib/demo-auth-context";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search["redirect"] === "string" ? search["redirect"] : "",
  }),
  head: () => ({
    meta: [
      { title: "Secure Access Portal — Resolve" },
      { name: "description", content: "Access the Resolve demonstration workspace." },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect } = Route.useSearch();
  const { login } = useDemoAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    await new Promise((resolve) => window.setTimeout(resolve, 350));

    if (login(username, password)) {
      window.location.assign(safeInternalRedirect(redirect));
      return;
    }

    setError("The email or password is incorrect. Check the demo credentials and try again.");
    setLoading(false);
  };

  return (
    <main className="resolve-public relative flex min-h-screen items-center justify-center overflow-hidden bg-[#080e18] px-4 py-10 text-slate-100 sm:px-6">
      <div
        className="resolve-grid pointer-events-none fixed inset-0 opacity-30"
        aria-hidden="true"
      />
      <div className="pointer-events-none absolute -right-32 -top-20 size-[440px] rounded-full bg-cyan-400/[0.07] blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 -left-20 size-[420px] rounded-full bg-blue-500/[0.07] blur-[120px]" />

      <div className="relative z-[1] w-full max-w-[440px]">
        <div className="mb-8 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-md text-sm text-slate-400 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <ArrowLeft className="size-4" /> Back to Resolve
          </Link>
          <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.16em] text-slate-500">
            <ShieldCheck className="size-4 text-cyan-200" /> DEMO ENVIRONMENT
          </div>
        </div>

        <section className="rounded-2xl border border-white/[0.11] bg-[#0e1725]/95 p-6 shadow-[0_30px_100px_rgba(0,0,0,0.42)] sm:p-9">
          <Link to="/" aria-label="Resolve home" className="inline-flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl border border-cyan-300/20 bg-cyan-300/10 text-xl font-bold text-cyan-100">
              R
            </span>
            <span className="text-xl font-semibold tracking-tight text-white">Resolve</span>
          </Link>

          <div className="mt-9">
            <p className="font-mono text-[10px] uppercase tracking-[0.19em] text-cyan-200/80">
              Identity verification
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white">
              Secure Access Portal
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Sign in to continue to the Resolve operations workspace.
            </p>
          </div>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Username or email</span>
              <span className="relative mt-2 block">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  name="username"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="name@organization.com"
                  className="w-full rounded-lg border border-white/[0.12] bg-[#080e18] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-200/50 focus:ring-2 focus:ring-cyan-200/10"
                />
              </span>
            </label>

            <div>
              <label htmlFor="demo-password" className="text-xs font-medium text-slate-300">
                Password
              </label>
              <span className="relative mt-2 block">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="demo-password"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-white/[0.12] bg-[#080e18] py-3 pl-10 pr-12 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-200/50 focus:ring-2 focus:ring-cyan-200/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </span>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-rose-300/20 bg-rose-300/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-300 px-4 py-3 text-sm font-semibold text-[#07121d] transition hover:bg-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1725] disabled:cursor-wait disabled:opacity-70"
            >
              {loading ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-[#07121d]/30 border-t-[#07121d]" />
                  Verifying access…
                </>
              ) : (
                <>
                  <LockKeyhole className="size-4" /> Sign in to Resolve
                </>
              )}
            </button>
          </form>

          <div className="mt-6 rounded-lg border border-white/[0.08] bg-white/[0.025] p-3.5">
            <p className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">
              Demonstration credentials
            </p>
            <p className="mt-2 text-xs text-slate-300">
              <span className="text-slate-500">User</span>
              <span className="ml-2 font-mono">{DEMO_CREDENTIALS.username}</span>
            </p>
            <p className="mt-1 text-xs text-slate-300">
              <span className="text-slate-500">Pass</span>
              <span className="ml-2 font-mono">{DEMO_CREDENTIALS.password}</span>
            </p>
          </div>
          <p className="mt-5 text-center text-[11px] leading-5 text-slate-500">
            Demo-only access gate. Credentials are checked in this browser and do not represent
            production authentication.
          </p>
        </section>
        <p className="mt-5 text-center text-[10px] font-mono uppercase tracking-[0.14em] text-slate-600">
          Resolve · Identity · Governance · Operations
        </p>
      </div>
    </main>
  );
}
