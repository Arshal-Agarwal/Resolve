import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { Permission } from "@/auth/types/auth.types";
import { useAuthorization } from "@/auth/context/AuthContext";
import { useResolve } from "@/lib/resolve-store";
import { canAccessPlatformAdmin } from "./access";

export function PlatformAdminGuard({
  children,
  permission,
}: {
  children: ReactNode;
  permission?: Permission;
}) {
  const { hasPermission, hasRole } = useAuthorization();
  const { ready } = useResolve();
  const allowed = canAccessPlatformAdmin({
    isPlatformAdmin: hasRole("role-platform-admin"),
    canViewDashboard: hasPermission("dashboard.view"),
    canViewModule: permission ? hasPermission(permission) : true,
  });

  if (!ready) {
    return (
      <div role="status" className="min-h-screen bg-background p-8 text-sm text-muted">
        Loading platform access…
      </div>
    );
  }

  if (!allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <section
          role="alert"
          className="w-full max-w-md rounded-xl border border-border bg-surface-solid p-6 text-center"
        >
          <h1 className="text-lg font-semibold">Access restricted</h1>
          <p className="mt-2 text-sm text-muted">
            Platform administration is available only to authorized platform administrators.
          </p>
          <Link
            to="/app"
            className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Return to Resolve
          </Link>
        </section>
      </main>
    );
  }

  return children;
}
