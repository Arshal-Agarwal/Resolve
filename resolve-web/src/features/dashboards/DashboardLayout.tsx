import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Crumb, Shell } from "@/components/Shell";
import { useAuthorization } from "@/auth/context/AuthContext";

export function DashboardLayout({
  area,
  title,
  description,
  actions,
  children,
}: {
  area: string;
  title: string;
  description: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { hasPermission, hasRole } = useAuthorization();

  return (
    <Shell
      breadcrumb={<Crumb parts={["Dashboards", area, title]} />}
      actions={actions}
      collapsibleSidebar
    >
      <main className="mx-auto w-full max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8">
        <header className="rise mb-6">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{area}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{description}</p>
        </header>
        <nav aria-label="Dashboard switcher" className="mb-5 flex flex-wrap gap-2">
          {hasRole("role-platform-admin") && hasPermission("dashboard.view") && (
            <Link
              to="/admin"
              aria-current={area === "Platform administration" ? "page" : undefined}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold ${area === "Platform administration" ? "border-primary/20 bg-primary/10 text-primary" : "border-border bg-surface-solid text-muted hover:text-foreground"}`}
            >
              Platform administration
            </Link>
          )}
          {hasPermission("dashboard.view") && (
            <Link
              to="/app"
              className="rounded-lg border border-border bg-surface-solid px-3 py-2 text-xs font-semibold text-muted hover:text-foreground"
            >
              Resolve workspace
            </Link>
          )}
        </nav>
        {children}
      </main>
    </Shell>
  );
}
