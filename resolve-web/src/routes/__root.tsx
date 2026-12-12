import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { ResolveProvider } from "../lib/resolve-store";
import { AuthProvider } from "../lib/auth";
import { AuthorizationProvider } from "../auth/context/AuthContext";
import { safeInternalRedirect, useAuth } from "../lib/auth-context";
import { useResolve } from "../lib/resolve-store";
import { isLocalDashboardPreview } from "../features/platform-admin/localDemo";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Resolve — Case & Workflow Ops" },
      {
        name: "description",
        content:
          "Design custom workflows with tasks, approval gates and hierarchy, and run cases on them.",
      },
      { name: "author", content: "Resolve" },
      { property: "og:title", content: "Resolve — Case & Workflow Ops" },
      {
        property: "og:description",
        content:
          "Design custom workflows with tasks, approval gates and hierarchy, and run cases on them.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        href: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">R</text></svg>',
        type: "image/svg+xml",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ResolveProvider>
          <AuthorizationProvider>
            <AuthGate />
          </AuthorizationProvider>
        </ResolveProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

function AuthGate() {
  const { status } = useAuth();
  const { loadErrors, reload, clearLoadErrors } = useResolve();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const isPublicRoute = [
    "/",
    "/login",
    "/forgot-password",
    "/reset-password",
    "/set-password",
  ].includes(pathname);
  const isLocalDemoRoute =
    import.meta.env.DEV &&
    isLocalDashboardPreview(
      pathname,
      typeof window === "undefined" ? "localhost" : window.location.hostname,
      import.meta.env.DEV,
    );
  const redirect = safeInternalRedirect(`${pathname}${search}`);
  const loginRedirect = new URLSearchParams(search).get("redirect") ?? undefined;

  useEffect(() => {
    if (loadErrors.length === 0) return;
    const timeout = window.setTimeout(clearLoadErrors, 8000);
    return () => window.clearTimeout(timeout);
  }, [loadErrors, clearLoadErrors]);

  useEffect(() => {
    if (status === "unauthenticated" && !isPublicRoute && !isLocalDemoRoute) {
      window.location.replace(`/login?redirect=${encodeURIComponent(redirect)}`);
      return;
    }
    if (status === "authenticated" && pathname === "/login") {
      window.location.replace(safeInternalRedirect(loginRedirect));
    }
  }, [status, isPublicRoute, isLocalDemoRoute, pathname, redirect, loginRedirect]);

  if (!isPublicRoute && !isLocalDemoRoute && status !== "authenticated") return null;
  if (pathname === "/login" && status === "checking") return null;
  if (pathname === "/login" && status === "authenticated") return null;

  if (status === "unavailable" && !isLocalDemoRoute) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <p role="alert" className="text-sm text-danger">
          Resolve authentication is temporarily unavailable. Please try again shortly.
        </p>
      </main>
    );
  }

  // Required: nested routes render here. Removing <Outlet /> breaks all child routes.
  return (
    <>
      {status === "authenticated" && loadErrors.length > 0 && (
        <aside
          role="alert"
          className="fixed inset-x-4 top-4 z-[100] mx-auto max-w-3xl rounded-xl border border-danger/30 bg-surface-solid p-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Some backend data could not be loaded
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {loadErrors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => void reload()}
              className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-foreground/5"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={clearLoadErrors}
              className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-muted hover:bg-foreground/5 hover:text-foreground"
              aria-label="Dismiss backend errors"
            >
              Dismiss
            </button>
          </div>
        </aside>
      )}
      <Outlet />
    </>
  );
}
