import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { isLocalDashboardPreview } from "@/features/platform-admin/localDemo";

type PreviewRoute = "/admin-demo" | "/soc" | "/health";

const dashboards: { to: PreviewRoute; label: string }[] = [
  { to: "/admin-demo", label: "Platform Admin" },
  { to: "/soc", label: "SOC Operations" },
  { to: "/health", label: "Service Health" },
];

export function LocalPreviewLayout({
  path,
  title,
  description,
  children,
}: {
  path: PreviewRoute;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const allowed =
    import.meta.env.DEV &&
    isLocalDashboardPreview(
      path,
      typeof window === "undefined" ? "localhost" : window.location.hostname,
      import.meta.env.DEV,
    );

  if (!allowed) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-4">
        <p role="alert" className="rounded-xl border border-border bg-surface-solid p-6 text-sm">
          This preview is available only from a local development server.
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              R
            </div>
            <div>
              <p className="text-sm font-semibold">Resolve</p>
              <p className="font-mono text-[10px] text-muted">LOCAL OPERATIONS PREVIEW</p>
            </div>
          </div>
          <span className="rounded-lg border border-border bg-surface-solid px-3 py-2 text-xs font-medium text-muted">
            Preview mode · read-only
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-[1480px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section role="status" className="rounded-xl border border-warn/30 bg-warn/5 p-4">
          <p className="text-sm font-semibold">Local preview — synthetic data only</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            This page does not call Resolve services, read your database, or save changes.
          </p>
        </section>

        <nav aria-label="Operations dashboards" className="flex flex-wrap gap-2">
          {dashboards.map((dashboard) => (
            <Link
              key={dashboard.to}
              to={dashboard.to}
              aria-current={path === dashboard.to ? "page" : undefined}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                path === dashboard.to
                  ? "border-primary/20 bg-primary/10 text-primary"
                  : "border-border bg-surface-solid text-muted hover:text-foreground"
              }`}
            >
              {dashboard.label}
            </Link>
          ))}
        </nav>

        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
            Resolve operations
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p>
        </header>
        {children}
      </div>
    </main>
  );
}
