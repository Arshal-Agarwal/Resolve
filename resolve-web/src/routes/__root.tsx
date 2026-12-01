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
import { DemoAuthProvider } from "../lib/demo-auth";
import { AuthorizationProvider } from "../auth/context/AuthContext";
import { useAuthorization } from "../auth/context/AuthContext";
import { AccessDenied } from "../auth/components/AccessDenied";
import type { Permission } from "../auth/types/auth.types";
import { safeInternalRedirect, useDemoAuth } from "../lib/demo-auth-context";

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
      <DemoAuthProvider>
        <ResolveProvider>
          <AuthorizationProvider>
            <DemoAuthGate />
          </AuthorizationProvider>
        </ResolveProvider>
      </DemoAuthProvider>
    </QueryClientProvider>
  );
}

function DemoAuthGate() {
  const { status } = useDemoAuth();
  const authorization = useAuthorization();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const isPublicRoute = pathname === "/" || pathname === "/login";
  const redirect = safeInternalRedirect(`${pathname}${search}`);
  const loginRedirect = new URLSearchParams(search).get("redirect") ?? undefined;

  useEffect(() => {
    if (status === "unauthenticated" && !isPublicRoute) {
      window.location.replace(`/login?redirect=${encodeURIComponent(redirect)}`);
      return;
    }
    if (status === "authenticated" && pathname === "/login") {
      window.location.replace(safeInternalRedirect(loginRedirect));
    }
  }, [status, isPublicRoute, pathname, redirect, loginRedirect]);

  if (!isPublicRoute && status !== "authenticated") return null;
  if (pathname === "/login" && status === "checking") return null;
  if (pathname === "/login" && status === "authenticated") return null;

  const routePermissions: Record<string, Permission> = {
    "/app": "dashboard.view",
    "/cases": "cases.view",
    "/tasks": "case_tasks.view",
    "/approvals": "approvals.view",
    "/documents": "documents.view",
    "/workflows": "workflows.view",
    "/organization": "organizations.view",
    "/users": "users.view",
    "/teams": "users.view",
    "/rbac/roles": "roles.view",
    "/audit": "audit.view",
    "/demo/crud": "security.view",
  };
  const matchedRoute = Object.keys(routePermissions)
    .sort((a, b) => b.length - a.length)
    .find((route) => pathname === route || pathname.startsWith(`${route}/`));
  const matchedPermission = matchedRoute ? routePermissions[matchedRoute] : undefined;
  if (matchedPermission && !authorization.hasPermission(matchedPermission) && pathname !== "/app") {
    return <AccessDenied />;
  }

  const caseMatch = pathname.match(/^\/cases\/([^/]+)$/);
  if (caseMatch?.[1] && !authorization.canAccessCase(decodeURIComponent(caseMatch[1]))) {
    return <AccessDenied reason="This case is outside your permitted demo access." />;
  }
  const workflowMatch = pathname.match(/^\/workflows\/([^/]+)$/);
  if (
    workflowMatch?.[1] &&
    !authorization.canAccessWorkflow(decodeURIComponent(workflowMatch[1]))
  ) {
    return <AccessDenied reason="This workflow is outside your permitted demo access." />;
  }

  // Required: nested routes render here. Removing <Outlet /> breaks all child routes.
  return <Outlet />;
}
