import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useAuthorization } from "@/auth/context/AuthContext";

export function AccessDenied({
  reason = "This page or record is outside your permitted demo access.",
}: {
  reason?: string;
}) {
  const { currentUser } = useAuthorization();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <section className="w-full max-w-md rounded-xl border border-border bg-surface p-6 text-center shadow-xl">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-danger/10 text-danger">
          <ShieldAlert className="size-6" />
        </div>
        <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.15em] text-danger">
          Access Restricted
        </p>
        <h1 className="mt-2 text-xl font-bold">Access Denied</h1>
        <p className="mt-2 text-sm text-muted">{reason}</p>
        <p className="mt-3 font-mono text-[10px] text-muted">
          DEMO ROLE: {currentUser?.role ?? "No role"} ·{" "}
          {currentUser?.organizationId ?? "No organization"}
        </p>
        <Link
          to="/app"
          className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Return to permitted dashboard
        </Link>
      </section>
    </main>
  );
}
