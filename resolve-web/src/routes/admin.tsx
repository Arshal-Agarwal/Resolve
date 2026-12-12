import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DashboardLayout } from "@/features/dashboards/DashboardLayout";
import { PlatformAdminGuard } from "@/features/platform-admin/PlatformAdminGuard";
import { buildCreatedAtTrend, type TrendRange } from "@/features/platform-admin/metrics";
import { getPlatformOrganizationCounts } from "@/services/platformAdminApi";
import { useResolve, timeAgo } from "@/lib/resolve-store";
import { useAuth } from "@/lib/auth-context";
import { useAuthorization } from "@/auth/context/AuthContext";
import { Select, Tag } from "@/components/bits";

export const Route = createFileRoute("/admin")({ component: PlatformAdminPage });

function PlatformAdminPage() {
  return (
    <PlatformAdminGuard>
      <PlatformOverview />
    </PlatformAdminGuard>
  );
}

function PlatformOverview() {
  const { accessToken } = useAuth();
  const { organizations, users, teams, cases, approvals, auditEvents, loadErrors, ready } =
    useResolve();
  const { currentUser, hasPermission, getAccessibleRecords } = useAuthorization();
  const casesAvailable = hasPermission("cases.view");
  const approvalsAvailable = hasPermission("approvals.view");
  const organizationsAvailable = hasPermission("organizations.view");
  const usersAvailable = hasPermission("users.view");
  const [range, setRange] = useState<TrendRange>("90d");
  const [organizationCounts, setOrganizationCounts] = useState<{
    total: number;
    active: number;
  } | null>(null);
  const [organizationError, setOrganizationError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!accessToken || !hasPermission("organizations.view")) return;
    const controller = new AbortController();
    setOrganizationError(null);
    void getPlatformOrganizationCounts(accessToken, controller.signal)
      .then(setOrganizationCounts)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setOrganizationCounts(null);
        setOrganizationError(
          error instanceof Error ? error.message : "Organization totals could not be loaded.",
        );
      });
    return () => controller.abort();
  }, [accessToken, hasPermission, retry]);

  const currentTenantUsers = users.filter(
    (user) => user.organizationId === currentUser?.organizationId,
  );
  const visibleCases = useMemo(() => getAccessibleRecords(cases), [cases, getAccessibleRecords]);
  const pendingApprovals = approvalsAvailable
    ? approvals.filter((approval) => approval.status === "pending")
    : [];
  const recentActivity = [...auditEvents]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, 6);
  const organizationHistoryComplete =
    organizationCounts !== null && organizationCounts.total === organizations.length;
  const organizationTrend = buildCreatedAtTrend(
    organizationHistoryComplete ? organizations : [],
    range,
  );
  const caseTrend = buildCreatedAtTrend(casesAvailable ? visibleCases : [], range);
  const caseStatusCounts = [
    { key: "open", label: "Open", color: "bg-primary" },
    { key: "in_review", label: "In review", color: "bg-warn" },
    { key: "blocked", label: "Blocked", color: "bg-danger" },
    { key: "resolved", label: "Resolved", color: "bg-success" },
  ].map((item) => ({
    ...item,
    value: visibleCases.filter((caseRecord) => caseRecord.status === item.key).length,
  }));
  const platformMetricsReady = organizationsAvailable;
  const organizationValue = !platformMetricsReady
    ? "Restricted"
    : organizationError
      ? "Unavailable"
      : (organizationCounts?.total.toLocaleString() ?? "Loading");
  const activeOrganizationValue = !platformMetricsReady
    ? "Restricted"
    : organizationError
      ? "Unavailable"
      : (organizationCounts?.active.toLocaleString() ?? "Loading");
  const currentUserValue = usersAvailable
    ? currentTenantUsers.length.toLocaleString()
    : "Restricted";
  const currentUserActiveValue = usersAvailable
    ? currentTenantUsers.filter((user) => user.status === "active").length.toLocaleString()
    : "Restricted";
  const teamValue = usersAvailable ? teams.length.toLocaleString() : "Restricted";

  return (
    <DashboardLayout
      area="Platform administration"
      title="Platform overview"
      description="Manage organizations and open the existing tenant-scoped administration tools."
    >
      <div className="space-y-6">
        <section
          aria-label="Data scope"
          className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-sm font-semibold">Platform and tenant data are separated</p>
            <p className="mt-1 text-xs text-muted">
              Organization totals are platform-wide. Users, teams, and audit activity below are
              limited to the active organization. Case counts include records the backend authorizes
              for your platform role.
            </p>
          </div>
          <Tag tone="primary">
            {currentUser?.organizationId
              ? organizations.find((organization) => organization.id === currentUser.organizationId)
                  ?.name || "Active organization"
              : "Active organization"}
          </Tag>
        </section>

        {organizationError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm"
          >
            <span>{organizationError}</span>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="rounded-lg border border-border px-3 py-1.5 font-medium hover:bg-foreground/5"
            >
              Retry organization totals
            </button>
          </div>
        )}

        <section aria-label="Platform metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Organizations"
            value={organizationValue}
            note="Platform-wide · exact service total"
            to={organizationsAvailable ? "/admin/organizations" : undefined}
          />
          <MetricCard
            label="Active organizations"
            value={activeOrganizationValue}
            note="Platform-wide · exact service total"
            to={organizationsAvailable ? "/admin/organizations" : undefined}
          />
          <MetricCard
            label="Users"
            value={currentUserValue}
            note="Loaded in active organization"
            to={usersAvailable ? "/admin/users" : undefined}
          />
          <MetricCard
            label="Active users"
            value={currentUserActiveValue}
            note="Loaded in active organization"
            to={usersAvailable ? "/admin/users" : undefined}
          />
          <MetricCard
            label="Teams"
            value={teamValue}
            note="Loaded in active organization"
            to={usersAvailable ? "/teams" : undefined}
          />
          <MetricCard
            label="Cases"
            value={casesAvailable ? visibleCases.length.toLocaleString() : "Restricted"}
            note="Backend-authorized records loaded"
            to={casesAvailable ? "/cases" : undefined}
          />
          <MetricCard
            label="Open cases"
            value={
              casesAvailable
                ? visibleCases
                    .filter((caseRecord) => caseRecord.status !== "resolved")
                    .length.toLocaleString()
                : "Restricted"
            }
            note="Backend-authorized records loaded"
            to={casesAvailable ? "/cases" : undefined}
          />
          <MetricCard
            label="Pending approvals"
            value={approvalsAvailable ? pendingApprovals.length.toLocaleString() : "Restricted"}
            note="Loaded from accessible cases"
            to={approvalsAvailable ? "/approvals" : undefined}
          />
        </section>

        {!platformMetricsReady && (
          <p role="status" className="text-sm text-muted">
            Platform organization totals are not available to this account.
          </p>
        )}

        <section className="rounded-xl border border-border bg-surface-solid p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Platform trends</h2>
              <p className="mt-1 text-xs text-muted">
                Organization growth is shown only when the full organization list is loaded. Case
                history uses backend-authorized records.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              Date range
              <Select
                value={range}
                onChange={(event) => setRange(event.target.value as TrendRange)}
                aria-label="Select trend date range"
                className="w-auto"
              >
                <option value="30d">Last 30 days</option>
                <option value="90d">Last 90 days</option>
                <option value="12m">Last 12 months</option>
              </Select>
            </label>
          </div>
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <TrendChart
              title="Organization growth"
              subtitle="Platform-wide organizations created"
              data={organizationTrend}
              unavailable={!organizationsAvailable || !organizationHistoryComplete}
              unavailableMessage={
                !organizationsAvailable
                  ? "Organization history is not available to this account."
                  : organizationCounts
                    ? "Growth history is unavailable because the complete organization list is not loaded."
                    : "Waiting for platform organization totals."
              }
            />
            <TrendChart
              title="Case volume"
              subtitle="Backend-authorized case records loaded"
              data={caseTrend}
              unavailable={
                !casesAvailable || loadErrors.some((error) => error.startsWith("Cases:")) || !ready
              }
              unavailableMessage={
                !casesAvailable
                  ? "Case data is not available to this account."
                  : "Case history could not be loaded. Use retry from the Resolve data notice."
              }
            />
          </div>
          <div className="mt-5 rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Case status distribution</h3>
              <span className="text-xs text-muted">Authorized records loaded</span>
            </div>
            {casesAvailable ? (
              <>
                <div
                  className="mt-4 flex h-3 overflow-hidden rounded-full bg-foreground/5"
                  role="img"
                  aria-label={caseStatusCounts
                    .map((item) => `${item.label}: ${item.value}`)
                    .join(", ")}
                >
                  {caseStatusCounts.map((item) => (
                    <div
                      key={item.key}
                      className={item.color}
                      style={{
                        width: `${(100 * item.value) / (visibleCases.length || 1)}%`,
                      }}
                    />
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                  {caseStatusCounts.map((item) => (
                    <p key={item.key} className="flex items-center gap-2 text-xs text-muted">
                      <span className={`size-2 rounded-full ${item.color}`} />
                      {item.label}
                      <strong className="tabular-nums text-foreground">{item.value}</strong>
                    </p>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-4 text-sm text-muted">
                Case status data is not available to this account.
              </p>
            )}
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="rounded-xl border border-border bg-surface-solid p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">Recent activity</h2>
                <p className="mt-1 text-xs text-muted">Active organization only</p>
              </div>
              {hasPermission("audit.view") && (
                <Link
                  to="/admin/activity"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Open activity
                </Link>
              )}
            </div>
            {hasPermission("audit.view") ? (
              recentActivity.length ? (
                <ul className="mt-4 divide-y divide-border">
                  {recentActivity.map((event) => (
                    <li key={event.id} className="flex flex-wrap items-center gap-3 py-3">
                      <Tag tone="muted">{event.resourceType}</Tag>
                      <span className="min-w-0 flex-1 text-sm font-medium">{event.action}</span>
                      <span className="font-mono text-[10px] text-muted">
                        {Number.isFinite(Date.parse(event.timestamp))
                          ? timeAgo(event.timestamp)
                          : "Time unavailable"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
                  No recent activity is available in the active organization.
                </p>
              )
            ) : (
              <p className="mt-4 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
                Audit activity is not available to this account.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface-solid p-4 sm:p-5">
            <h2 className="text-base font-semibold">Administration modules</h2>
            <p className="mt-1 text-xs text-muted">
              Only supported, permission-gated destinations.
            </p>
            <div className="mt-4 grid gap-2">
              {hasPermission("organizations.view") && (
                <ModuleLink
                  to="/admin/organizations"
                  title="Organization management"
                  description="Search, create, update, and change organization status."
                />
              )}
              {hasPermission("users.view") && (
                <ModuleLink
                  to="/admin/users"
                  title="User directory"
                  description="View users available in the active organization."
                />
              )}
              {hasPermission("roles.view") && (
                <ModuleLink
                  to="/rbac/roles"
                  title="Roles and permissions"
                  description="Use the existing RBAC management interface."
                />
              )}
              {hasPermission("audit.view") && (
                <ModuleLink
                  to="/admin/activity"
                  title="Administrative activity"
                  description="Search tenant-scoped audit events and inspect redacted details."
                />
              )}
              {hasPermission("dashboard.view") && (
                <ModuleLink
                  to="/app"
                  title="Resolve application"
                  description="Return to the existing Resolve workspace."
                />
              )}
            </div>
            <div className="mt-4 rounded-lg border border-border bg-background p-3">
              <p className="text-sm font-medium">Platform settings</p>
              <p className="mt-1 text-xs leading-5 text-muted">
                No platform-wide settings endpoint is implemented. Organization-specific controls
                remain in the supported organization service; no non-persistent controls are shown.
              </p>
            </div>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}

function MetricCard({
  label,
  value,
  note,
  to,
}: {
  label: string;
  value: string;
  note: string;
  to?: string | undefined;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted">{label}</span>
        {to && (
          <span className="text-primary transition-transform group-hover:translate-x-0.5">→</span>
        )}
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] text-muted">{note}</p>
    </>
  );
  const className = "rounded-xl border border-border bg-surface-solid p-4";
  return to ? (
    <Link
      to={to}
      className={`${className} group transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

function TrendChart({
  title,
  subtitle,
  data,
  unavailable,
  unavailableMessage,
}: {
  title: string;
  subtitle: string;
  data: { label: string; value: number }[];
  unavailable: boolean;
  unavailableMessage: string;
}) {
  return (
    <section className="min-w-0 rounded-lg border border-border p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-1 text-xs text-muted">{subtitle}</p>
      {unavailable ? (
        <p className="mt-5 grid h-[220px] place-items-center rounded-lg bg-background px-5 text-center text-sm text-muted">
          {unavailableMessage}
        </p>
      ) : (
        <div className="mt-4 h-[220px] min-w-0" role="img" aria-label={`${title} chart`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--muted)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: "var(--muted)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 10,
                  borderColor: "var(--border)",
                  background: "var(--surface-solid)",
                  color: "var(--foreground)",
                }}
              />
              <Bar dataKey="value" name="Created" fill="var(--primary)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function ModuleLink({
  to,
  title,
  description,
}: {
  to: string;
  title: string;
  description: string;
}) {
  return (
    <Link
      to={to}
      className="rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="mt-1 block text-xs text-muted">{description}</span>
    </Link>
  );
}
