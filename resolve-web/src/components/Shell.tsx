import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  ScrollText,
  Building2,
  Database,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { timeAgo, useResolve } from "@/lib/resolve-store";
import { useAuth } from "@/lib/auth-context";
import { useAuthorization } from "@/auth/context/AuthContext";
import { searchResolve, type GlobalSearchResponse } from "@/services/globalSearchService";

const NOTIFICATION_API_URL = (
  import.meta.env["VITE_NOTIFICATION_API_URL"] || "http://localhost:3007"
).replace(/\/$/, "");

interface InboxNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

interface NotificationPage {
  content: InboxNotification[];
  unreadCount: number;
}

function NavItem({
  to,
  label,
  icon,
  collapsed = false,
}: {
  to: string;
  label: string;
  icon: ReactNode;
  collapsed?: boolean;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === "/app" }}
      title={label}
      aria-label={label}
      className={`flex items-center ${collapsed ? "justify-center px-2.5" : "gap-2.5 px-2.5"} py-2 rounded-lg text-sm font-medium text-foreground/70 hover:bg-foreground/5 transition-colors`}
      activeProps={{
        className: `flex items-center ${collapsed ? "justify-center px-2.5" : "gap-2.5 px-2.5"} py-2 rounded-lg text-sm font-medium bg-primary/10 text-primary ring-1 ring-primary/20`,
      }}
    >
      <span className="size-4 grid place-items-center text-muted [&>*]:size-4">{icon}</span>
      <span className={collapsed ? "sr-only" : ""}>{label}</span>
    </Link>
  );
}

function NavGroup({
  label,
  children,
  collapsed = false,
}: {
  label: string;
  children: ReactNode;
  collapsed?: boolean;
}) {
  return (
    <div className="space-y-0.5">
      {!collapsed && (
        <p className="px-2 pb-1 pt-3 text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
          {label}
        </p>
      )}
      {children}
    </div>
  );
}

function NotificationBell() {
  const { accessToken, status, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${NOTIFICATION_API_URL}/api/v1/notifications?page=0&size=20`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await response.json()) as NotificationPage & {
        error?: { message?: string };
      };
      if (!response.ok)
        throw new Error(body.error?.message || "Notifications could not be loaded.");
      setNotifications(body.content);
      setUnreadCount(body.unreadCount);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Notifications could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (status !== "authenticated" || !accessToken) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    void loadNotifications();
    const interval = window.setInterval(() => void loadNotifications(), 30_000);
    return () => window.clearInterval(interval);
  }, [accessToken, loadNotifications, status, user?.id, user?.organizationId]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!accessToken) return;
      setSaving(true);
      setError(null);
      try {
        const response = await fetch(
          `${NOTIFICATION_API_URL}/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
          { method: "PATCH", headers: { Authorization: `Bearer ${accessToken}` } },
        );
        const body = (await response.json()) as InboxNotification & {
          error?: { message?: string };
        };
        if (!response.ok)
          throw new Error(body.error?.message || "Notification could not be marked read.");
        setNotifications((current) =>
          current.map((notification) =>
            notification.id === notificationId ? { ...notification, isRead: true } : notification,
          ),
        );
        setUnreadCount((current) =>
          Math.max(
            0,
            current -
              (notifications.find((item) => item.id === notificationId && !item.isRead) ? 1 : 0),
          ),
        );
      } catch (requestError) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Notification could not be marked read.",
        );
      } finally {
        setSaving(false);
      }
    },
    [accessToken, notifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!accessToken) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`${NOTIFICATION_API_URL}/api/v1/notifications/read-all`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok)
        throw new Error(body.error?.message || "Notifications could not be marked read.");
      setNotifications((current) =>
        current.map((notification) => ({ ...notification, isRead: true })),
      );
      setUnreadCount(0);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Notifications could not be marked read.",
      );
    } finally {
      setSaving(false);
    }
  }, [accessToken]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) void loadNotifications();
        }}
        className="relative size-8 rounded-lg hover:bg-foreground/5 grid place-items-center text-muted hover:text-foreground transition-colors"
        aria-label="Notifications"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 size-2 rounded-full bg-danger ring-2 ring-background" />
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-10 w-80 rounded-xl border border-border bg-surface-solid backdrop-blur-2xl shadow-xl z-50 overflow-hidden rise">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <p className="text-sm font-semibold">Notifications</p>
            {unreadCount > 0 && (
              <button
                onClick={() => void markAllNotificationsRead()}
                disabled={saving}
                className="text-[11px] font-mono text-primary hover:text-primary/80"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {error && (
              <div className="px-4 py-3 text-xs text-danger" role="alert">
                <p>{error}</p>
                <button onClick={() => void loadNotifications()} className="mt-1 underline">
                  Retry
                </button>
              </div>
            )}
            {loading && notifications.length === 0 && (
              <p className="px-4 py-6 text-sm text-muted text-center">Loading notifications...</p>
            )}
            {notifications.length === 0 && !loading && !error && (
              <p className="px-4 py-6 text-sm text-muted text-center">No notifications</p>
            )}
            {notifications.map((n) => (
              <button
                key={n.id}
                onClick={() => void markNotificationRead(n.id)}
                disabled={saving}
                className={`w-full text-left px-4 py-3 border-b border-border last:border-0 hover:bg-foreground/5 transition-colors ${!n.isRead ? "bg-primary/5" : ""}`}
              >
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="size-1.5 rounded-full bg-primary shrink-0" />}
                  <p className={`text-sm font-medium ${!n.isRead ? "" : "text-muted"}`}>
                    {n.title}
                  </p>
                </div>
                <p className="text-xs text-muted mt-1 line-clamp-2">{n.body}</p>
                <p className="text-[10px] font-mono text-muted mt-1">{timeAgo(n.createdAt)}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PrototypeToast() {
  const { toast, clearToast } = useResolve();
  const toastId = toast?.id;

  useEffect(() => {
    if (!toastId || toast?.tone === "danger") return;
    const timeout = window.setTimeout(() => clearToast(toastId), 4200);
    return () => window.clearTimeout(timeout);
  }, [toastId, toast?.tone, clearToast]);

  if (!toast) return null;

  if (toast.tone === "danger") {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="mx-auto my-4 w-full max-w-3xl rounded-xl border border-danger/30 bg-danger/5 p-4"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{toast.title}</p>
            {toast.description && <p className="mt-1 text-xs text-muted">{toast.description}</p>}
          </div>
          <button
            onClick={() => clearToast(toast.id)}
            className="text-muted hover:text-foreground"
            aria-label="Dismiss error message"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
    );
  }

  const tone =
    toast.tone === "info" ? "border-primary/30 bg-primary/10" : "border-success/30 bg-success/10";

  return (
    <div
      className={`fixed bottom-4 right-4 z-[70] w-[min(380px,calc(100vw-32px))] rounded-xl border ${tone} bg-surface-solid p-4 shadow-xl backdrop-blur-xl rise`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 size-2 rounded-full bg-current text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{toast.title}</p>
          {toast.description && <p className="mt-1 text-xs text-muted">{toast.description}</p>}
        </div>
        <button
          onClick={() => clearToast(toast.id)}
          className="text-muted hover:text-foreground"
          aria-label="Dismiss notification"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function Shell({
  breadcrumb,
  actions,
  children,
  drawer,
  collapsibleSidebar = false,
}: {
  breadcrumb: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  drawer?: ReactNode;
  collapsibleSidebar?: boolean;
}) {
  const {
    workflows,
    cases,
    users,
    teams,
    roles,
    tasks,
    organizations,
    selectedOrganizationId,
    reload,
    notify,
  } = useResolve();
  const { currentUser, hasPermission, hasRole, canAccessCase } = useAuthorization();
  const { logout, switchOrganization, accessToken, status: authStatus } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tenantOpen, setTenantOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchPage, setSearchPage] = useState(0);
  const [searchResponse, setSearchResponse] = useState<GlobalSearchResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [tenantSwitching, setTenantSwitching] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const selectedOrganization =
    organizations.find((organization) => organization.id === selectedOrganizationId) ??
    organizations[0];
  const accessibleCases = cases.filter((caseRecord) => canAccessCase(caseRecord.id));
  const pending = accessibleCases.filter(
    (caseRecord) => caseRecord.status === "in_review" || caseRecord.status === "blocked",
  ).length;

  useEffect(() => {
    const query = searchQuery.trim();
    if (!searchOpen || authStatus !== "authenticated" || !accessToken || query.length < 2) {
      setSearchResponse(null);
      setSearchError(null);
      setSearchLoading(false);
      return;
    }

    const controller = new AbortController();
    const debounce = window.setTimeout(() => {
      setSearchLoading(true);
      setSearchError(null);
      if (searchPage === 0) setSearchResponse(null);
      searchResolve(query, accessToken, searchPage, controller.signal)
        .then((response) => {
          setSearchResponse((current) => {
            if (searchPage === 0 || !current) return response;
            const existing = new Set(current.content.map((item) => `${item.type}:${item.id}`));
            return {
              ...response,
              content: [
                ...current.content,
                ...response.content.filter((item) => !existing.has(`${item.type}:${item.id}`)),
              ],
            };
          });
        })
        .catch((requestError: unknown) => {
          if (controller.signal.aborted) return;
          setSearchError(
            requestError instanceof Error
              ? requestError.message
              : "Search is temporarily unavailable.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchLoading(false);
        });
    }, 180);
    return () => {
      window.clearTimeout(debounce);
      controller.abort();
    };
  }, [accessToken, authStatus, searchOpen, searchPage, searchQuery]);

  const openSearch = () => {
    setSearchOpen(true);
    setSearchQuery("");
    setSearchPage(0);
    setSearchResponse(null);
    setSearchError(null);
  };

  const renderSidebar = (mobile = false) => (
    <aside
      className={`${mobile ? "flex w-64" : `hidden md:flex ${collapsibleSidebar && sidebarCollapsed ? "w-16" : "w-64"}`} rise h-screen shrink-0 flex-col border-r border-border bg-surface backdrop-blur-xl transition-[width] duration-200 ${mobile ? "fixed inset-y-0 left-0 z-50 shadow-2xl" : "sticky top-0"}`}
    >
      <div
        className={`flex items-center ${!mobile && collapsibleSidebar && sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-5"} py-5`}
      >
        <div className="grid size-8 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
          R
        </div>
        <div
          className={`min-w-0 ${!mobile && collapsibleSidebar && sidebarCollapsed ? "hidden" : ""}`}
        >
          <p className="text-sm font-semibold leading-none tracking-tight">Resolve</p>
          <p className="mt-1 font-mono text-[10px] text-muted">CASE OPS</p>
        </div>
        {mobile && (
          <button
            onClick={() => setMobileOpen(false)}
            className="ml-auto rounded-md p-1.5 text-muted hover:bg-foreground/5 hover:text-foreground"
            aria-label="Close navigation"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <nav className="mt-1 flex-1 overflow-y-auto px-3 pb-4">
        <NavGroup label="Overview" collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}>
          {hasPermission("dashboard.view") && (
            <NavItem
              to="/app"
              label="Dashboard"
              icon={<LayoutDashboard />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasRole("role-platform-admin") && hasPermission("dashboard.view") && (
            <NavItem
              to="/admin"
              label="Platform administration"
              icon={<Building2 />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
        </NavGroup>
        <NavGroup label="Operations" collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}>
          {hasPermission("cases.view") && (
            <NavItem
              to="/cases"
              label="Cases"
              icon={<Activity />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("case_tasks.view") && (
            <NavItem
              to="/tasks"
              label="Tasks"
              icon={<Workflow />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("approvals.view") && (
            <NavItem
              to="/approvals"
              label="Approvals"
              icon={<ShieldCheck />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("documents.view") && (
            <NavItem
              to="/documents"
              label="Documents"
              icon={<Activity />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("workflows.view") && (
            <NavItem
              to="/workflows"
              label="Workflows"
              icon={<Workflow />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
        </NavGroup>
        <NavGroup
          label="Access & Identity"
          collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
        >
          {hasPermission("organizations.view") && (
            <NavItem
              to="/organization"
              label="Organization"
              icon={<Building2 />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("users.view") && (
            <NavItem
              to="/users"
              label="Users"
              icon={<Users />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("users.view") && (
            <NavItem
              to="/teams"
              label="Teams"
              icon={<Users />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
        </NavGroup>
        <NavGroup
          label="Security & Compliance"
          collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
        >
          {hasPermission("roles.view") && (
            <NavItem
              to="/rbac/roles"
              label="Roles & Permissions"
              icon={<ShieldCheck />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
          {hasPermission("audit.view") && (
            <NavItem
              to="/audit"
              label="Audit Log"
              icon={<ScrollText />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          )}
        </NavGroup>
        {hasPermission("security.view") && (
          <NavGroup
            label="Demonstration"
            collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
          >
            <NavItem
              to="/demo/crud"
              label="SQLite CRUD Demo"
              icon={<Database />}
              collapsed={!mobile && collapsibleSidebar && sidebarCollapsed}
            />
          </NavGroup>
        )}
      </nav>

      {!(!mobile && collapsibleSidebar && sidebarCollapsed) && (
        <div className="p-3">
          <div className="rounded-xl border border-border bg-surface-solid p-3 backdrop-blur-xl">
            <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
              Active workflows
            </p>
            <p className="mt-1 text-2xl font-bold tracking-tight">
              {workflows.filter((workflow) => workflow.status === "active").length}
            </p>
            <p className="mt-0.5 text-[11px] text-muted">{pending} awaiting attention</p>
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute -left-32 -top-40 size-[520px] rounded-full bg-primary/20 blur-[120px]" />
        <div className="absolute right-[-160px] top-1/3 size-[460px] rounded-full bg-sky-400/15 blur-[120px]" />
        <div className="absolute bottom-0 left-1/3 size-[420px] rounded-full bg-indigo-300/10 blur-[120px]" />
      </div>

      {mobileOpen && (
        <button
          className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-sm md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation overlay"
        />
      )}

      <div className="flex min-h-screen">
        {renderSidebar()}
        {mobileOpen && renderSidebar(true)}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-border bg-surface backdrop-blur-xl">
            <div className="flex flex-wrap items-center gap-2 px-3 py-3 sm:px-6">
              <button
                onClick={() => setMobileOpen(true)}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-foreground/5 hover:text-foreground md:hidden"
                aria-label="Open navigation"
              >
                <Menu className="size-4" />
              </button>

              {collapsibleSidebar && (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((value) => !value)}
                  className="hidden size-8 place-items-center rounded-lg text-muted hover:bg-foreground/5 hover:text-foreground md:grid"
                  aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                  aria-expanded={!sidebarCollapsed}
                >
                  {sidebarCollapsed ? (
                    <PanelLeftOpen className="size-4" />
                  ) : (
                    <PanelLeftClose className="size-4" />
                  )}
                </button>
              )}

              <div className="hidden min-w-0 items-center gap-2 text-sm sm:flex">{breadcrumb}</div>

              <div className="relative ml-auto">
                <button
                  onClick={() => setTenantOpen((value) => !value)}
                  className="flex max-w-[180px] items-center gap-2 rounded-lg border border-border bg-surface-solid px-2.5 py-1.5 text-sm hover:bg-foreground/5"
                  aria-expanded={tenantOpen}
                >
                  <Building2 className="size-4 shrink-0 text-muted" />
                  <span className="truncate">{selectedOrganization?.name ?? "Select tenant"}</span>
                  <ChevronDown className="size-3 shrink-0 text-muted" />
                </button>
                {tenantOpen && (
                  <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-border bg-surface-solid p-1.5 shadow-xl rise">
                    {organizations.map((organization) => (
                      <button
                        key={organization.id}
                        disabled={tenantSwitching || organization.status !== "ACTIVE"}
                        onClick={() => {
                          if (organization.id === selectedOrganizationId) {
                            setTenantOpen(false);
                            return;
                          }
                          setTenantSwitching(true);
                          void switchOrganization(organization.id)
                            .then(() => {
                              setTenantOpen(false);
                              notify("Organization context changed", organization.name, "info");
                            })
                            .catch((error: unknown) =>
                              notify(
                                "Organization switch failed",
                                error instanceof Error ? error.message : "The request failed.",
                                "danger",
                              ),
                            )
                            .finally(() => setTenantSwitching(false));
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-foreground/5 ${organization.id === selectedOrganizationId ? "bg-primary/5 text-primary" : ""}`}
                      >
                        <span className="min-w-0 flex-1 truncate">{organization.name}</span>
                        <span
                          className={`size-2 rounded-full ${organization.status === "ACTIVE" ? "bg-success" : "bg-danger"}`}
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={openSearch}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-foreground/5 hover:text-foreground"
                aria-label="Search Resolve"
              >
                <Search className="size-4" />
              </button>

              {actions}
              <NotificationBell />
              <div className="relative">
                <button
                  onClick={() => setProfileOpen((value) => !value)}
                  className="grid size-8 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary ring-1 ring-primary/20"
                  aria-label="Open user menu"
                >
                  {(currentUser?.name ?? "Unknown")
                    .split(/\s+/)
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </button>
                {profileOpen && (
                  <div className="absolute right-0 top-10 z-50 w-56 rounded-xl border border-border bg-surface-solid p-2 shadow-xl rise">
                    <div className="border-b border-border px-2 py-2">
                      <p className="text-sm font-medium">{currentUser?.name ?? "No demo user"}</p>
                      <p className="text-xs text-muted">
                        {currentUser?.role ?? "No role assigned"}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        void reload();
                        setProfileOpen(false);
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-foreground/5 hover:text-foreground"
                    >
                      <RotateCcw className="size-4" />
                      Reload workspace data
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await logout();
                          setProfileOpen(false);
                          window.location.assign("/login");
                        } catch (error) {
                          notify(
                            "Could not log out",
                            error instanceof Error
                              ? error.message
                              : "Authentication service is unavailable.",
                            "danger",
                          );
                        }
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-danger hover:bg-danger/10"
                    >
                      <LogOut className="size-4" />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <div className="flex min-h-0 flex-1">
            <main className="min-w-0 flex-1 overflow-x-auto">{children}</main>
            {drawer}
          </div>
        </div>
      </div>

      {searchOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-start justify-center bg-foreground/20 px-4 pt-[10vh] backdrop-blur-sm"
          onMouseDown={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-surface-solid shadow-2xl rise"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="size-4 text-muted" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setSearchPage(0);
                  setSearchResponse(null);
                }}
                placeholder="Search cases, workflows, tasks, users, teams, and roles..."
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="rounded-md px-2 py-1 font-mono text-[10px] text-muted hover:bg-foreground/5"
              >
                ESC
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-2">
              {searchError && (
                <p className="px-3 py-4 text-center text-sm text-danger" role="alert">
                  {searchError}
                </p>
              )}
              {searchLoading && (
                <p className="px-3 py-6 text-center text-sm text-muted" role="status">
                  Searching...
                </p>
              )}
              {searchQuery.trim().length < 2 && (
                <p className="px-3 py-8 text-center text-sm text-muted">
                  Type at least 2 characters to search.
                </p>
              )}
              {searchResponse?.content.length === 0 && !searchLoading && !searchError && (
                <p className="px-3 py-8 text-center text-sm text-muted">
                  {searchResponse.completeness === "complete"
                    ? "No matching records."
                    : "No matches in the sources that responded."}
                </p>
              )}
              {searchResponse?.content.map((result) => (
                <button
                  key={`${result.type}-${result.id}`}
                  onClick={() => {
                    setSearchOpen(false);
                    window.location.assign(result.href);
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-foreground/5"
                >
                  <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Search className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{result.title}</span>
                    <span className="block font-mono text-[10px] text-muted">
                      {result.type} - {result.subtitle}
                    </span>
                  </span>
                </button>
              ))}
              {searchResponse &&
                (searchResponse.hasMore === true ||
                  (searchResponse.completeness === "complete" && searchPage < 9)) &&
                searchPage < 9 && (
                  <button
                    className="w-full rounded-lg px-3 py-2 text-sm text-primary hover:bg-foreground/5 disabled:opacity-50"
                    disabled={searchLoading}
                    onClick={() => setSearchPage((page) => page + 1)}
                  >
                    Load more results
                  </button>
                )}
              {searchPage === 9 && searchResponse?.resultWindowLimited && (
                <p className="px-3 py-3 text-center text-xs text-muted">
                  Refine your query to search beyond the 100-result window.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <PrototypeToast />
    </div>
  );
}

export function Crumb({ parts }: { parts: string[] }) {
  return (
    <>
      {parts.map((p, i) => (
        <span key={p + i} className="flex items-center gap-2">
          {i > 0 && <span className="text-muted/50">/</span>}
          <span className={i === parts.length - 1 ? "font-medium" : "text-muted"}>{p}</span>
        </span>
      ))}
    </>
  );
}
