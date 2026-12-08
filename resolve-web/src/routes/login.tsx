import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { safeInternalRedirect, useAuth } from "@/lib/auth-context";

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
  const { login, verifyMfa, mfaRequired } = useAuth();
  const [email, setEmail] = useState("");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mfaRequired) {
        await verifyMfa(mfaCode);
      } else {
        const requiresMfa = await login(email, password, organizationSlug);
        if (requiresMfa) {
          setLoading(false);
          return;
        }
      }
      window.location.assign(safeInternalRedirect(redirect));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sign-in failed.");
      setLoading(false);
    }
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
            <ShieldCheck className="size-4 text-cyan-200" /> SECURE SIGN IN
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
              Authenticate to continue to the Resolve operations workspace.
            </p>
          </div>

          <form onSubmit={submit} className="mt-7 space-y-4">
            {mfaRequired ? (
              <label className="block">
                <span className="text-xs font-medium text-slate-300">Authenticator code</span>
                <input
                  type="text"
                  name="mfaCode"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(event) => setMfaCode(event.target.value)}
                  placeholder="6-digit code"
                  className="mt-2 w-full rounded-lg border border-white/[0.12] bg-[#080e18] px-3 py-3 text-sm text-white outline-none focus:border-cyan-200/50 focus:ring-2 focus:ring-cyan-200/10"
                />
              </label>
            ) : (
              <>
                <label className="block">
                  <span className="text-xs font-medium text-slate-300">Email</span>
                  <span className="relative mt-2 block">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@organization.com"
                      className="w-full rounded-lg border border-white/[0.12] bg-[#080e18] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-200/50 focus:ring-2 focus:ring-cyan-200/10"
                    />
                  </span>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-300">Organization slug</span>
                  <input
                    type="text"
                    name="organizationSlug"
                    autoComplete="organization"
                    required
                    value={organizationSlug}
                    onChange={(event) => setOrganizationSlug(event.target.value)}
                    placeholder="your-organization"
                    className="mt-2 w-full rounded-lg border border-white/[0.12] bg-[#080e18] px-3 py-3 text-sm text-white outline-none focus:border-cyan-200/50 focus:ring-2 focus:ring-cyan-200/10"
                  />
                </label>
                <div>
                  <label htmlFor="password" className="text-xs font-medium text-slate-300">
                    Password
                  </label>
                  <span className="relative mt-2 block">
                    <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="password"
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
                <div className="text-right">
                  <Link to="/forgot-password" className="text-xs text-cyan-200 hover:text-cyan-100">
                    Forgot password?
                  </Link>
                </div>
              </>
            )}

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
                  <LockKeyhole className="size-4" />{" "}
                  {mfaRequired ? "Verify and continue" : "Sign in to Resolve"}
                </>
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] leading-5 text-slate-500">
            Authentication is verified by Resolve Identity Services. Session refresh credentials are
            secured in an HTTP-only cookie.
          </p>
        </section>
        <p className="mt-5 text-center text-[10px] font-mono uppercase tracking-[0.14em] text-slate-600">
          Resolve · Identity · Governance · Operations
        </p>
      </div>
    </main>
  );
}
