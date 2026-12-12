import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/features/dashboards/DashboardLayout";
import { PlatformAdminGuard } from "@/features/platform-admin/PlatformAdminGuard";
import { getPlatformOrganization, type PlatformOrganization } from "@/services/platformAdminApi";
import { useAuth } from "@/lib/auth-context";
import { useResolve, timeAgo } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";
import { Tag } from "@/components/bits";

export const Route = createFileRoute("/admin/organizations/$id")({
  component: PlatformOrganizationPage,
});

type DetailTab = "overview" | "users" | "teams" | "cases" | "roles" | "activity";

function PlatformOrganizationPage() {
  return (
    <PlatformAdminGuard permission="organizations.view">
      <OrganizationDetails />
    </PlatformAdminGuard>
  );
}

function OrganizationDetails() {
  const { id } = Route.useParams();
  const { accessToken } = useAuth();
  const { users, teams, cases, roles, auditEvents, ready } = useResolve();
  const { currentUser, hasPermission, getAccessibleRecords } = useAuthorization();
  const [organization, setOrganization] = useState<PlatformOrganization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [tab, setTab] = useState<DetailTab>("overview");

  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      setError("Your session has expired. Sign in again.");
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void getPlatformOrganization(id, accessToken, controller.signal)
      .then(setOrganization)
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        setOrganization(null);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Organization details could not be loaded.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [accessToken, id, retry]);

  const isActiveTenant = organization?.id === currentUser?.organizationId;
  const organizationUsers = isActiveTenant
    ? users.filter((user) => user.organizationId === organization?.id)
    : [];
  const organizationTeams = isActiveTenant
    ? teams.filter((team) => !team.organizationId || team.organizationId === organization?.id)
    : [];
  const organizationCases = useMemo(
    () =>
      organization
        ? getAccessibleRecords(cases).filter((caseRecord) => caseRecord.organizationId === id)
        : [],
    [cases, getAccessibleRecords, id, organization],
  );
  const tabs: { id: DetailTab; label: string; permission?: Parameters<typeof hasPermission>[0] }[] =
    [
      { id: "overview", label: "Overview" },
      { id: "users", label: "Users", permission: "users.view" },
      { id: "teams", label: "Teams", permission: "users.view" },
      { id: "cases", label: "Cases", permission: "cases.view" },
      { id: "roles", label: "Roles", permission: "roles.view" },
      { id: "activity", label: "Activity", permission: "audit.view" },
    ];
  const visibleTabs = tabs.filter((item) => !item.permission || hasPermission(item.permission));
  const currentTenantActivity = isActiveTenant ? auditEvents.slice(0, 6) : [];

  return (
    <DashboardLayout
      area="Platform administration"
      title={organization?.name ?? "Organization details"}
      description="Organization profile and service-supported management views."
      actions={
        <Link
          to="/admin/organizations"
          className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-foreground/5"
        >
          All organizations
        </Link>
      }
    >
      {loading ? (
        <div role="status" className="space-y-3">
          <div className="h-20 animate-pulse rounded-xl bg-surface-solid" />
          <div className="h-64 animate-pulse rounded-xl bg-surface-solid" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="rounded-lg border border-border px-3 py-1.5 font-medium hover:bg-foreground/5"
          >
            Retry
          </button>
        </div>
      ) : organization ? (
        <div className="space-y-4">
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface-solid p-4 sm:flex-row sm:items-center">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-lg font-bold text-primary">
              {organization.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{organization.name}</h2>
                <Tag tone={organization.status === "ACTIVE" ? "success" : "danger"}>
                  {organization.status}
                </Tag>
                {isActiveTenant && <Tag tone="primary">Active tenant</Tag>}
              </div>
              <p className="mt-1 font-mono text-xs text-muted">
                {organization.slug} · {organization.id}
              </p>
            </div>
            <p className="text-xs text-muted">
              {organization.provisioningStatus
                ? `Provisioning: ${organization.provisioningStatus}`
                : "Provisioning status unavailable"}
            </p>
          </section>

          <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
            <div
              role="tablist"
              aria-label="Organization details"
              className="flex overflow-x-auto border-b border-border p-2"
            >
              {visibleTabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${tab === item.id ? "bg-primary/10 text-primary" : "text-muted hover:bg-foreground/5 hover:text-foreground"}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div role="tabpanel" className="p-4 sm:p-5">
              {tab === "overview" && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <DetailFact label="Organization name" value={organization.name} />
                  <DetailFact label="Slug" value={organization.slug} mono />
                  <DetailFact label="Status" value={organization.status} />
                  <DetailFact
                    label="Created"
                    value={
                      Number.isFinite(Date.parse(organization.createdAt))
                        ? new Date(organization.createdAt).toLocaleString()
                        : "Unavailable"
                    }
                  />
                  <DetailFact
                    label="Provisioning"
                    value={organization.provisioningStatus || "Unavailable"}
                  />
                  <DetailFact label="Organization ID" value={organization.id} mono />
                  <p className="sm:col-span-2 lg:col-span-3 rounded-lg border border-border bg-background p-3 text-xs leading-5 text-muted">
                    Usage totals and platform-wide user/team/audit details are not exposed by the
                    current service APIs. No values are inferred or estimated here.
                  </p>
                </div>
              )}
              {tab === "users" &&
                (isActiveTenant ? (
                  <ScopedList
                    title="Users in active organization"
                    description="The User-Team Service scopes its user directory to the authenticated organization."
                    entries={organizationUsers.map((user) => ({
                      id: user.id,
                      name: user.name,
                      detail: user.email,
                      badge: user.status,
                    }))}
                    link="/admin/users"
                    linkLabel="Open user directory"
                  />
                ) : (
                  <TenantScopeNotice />
                ))}
              {tab === "teams" &&
                (isActiveTenant ? (
                  <ScopedList
                    title="Teams in active organization"
                    description="Team records are available only in the authenticated organization context."
                    entries={organizationTeams.map((team) => ({
                      id: team.id,
                      name: team.name,
                      detail: team.description,
                      badge: team.status ?? "Active",
                    }))}
                    link="/teams"
                    linkLabel="Open teams"
                  />
                ) : (
                  <TenantScopeNotice />
                ))}
              {tab === "cases" &&
                (hasPermission("cases.view") ? (
                  <ScopedList
                    title="Backend-authorized cases"
                    description="Cases are returned only when the Case Service authorizes access for this platform role."
                    entries={organizationCases.map((caseRecord) => ({
                      id: caseRecord.id,
                      name: caseRecord.title,
                      detail: caseRecord.ref,
                      badge: caseRecord.status.replace("_", " "),
                    }))}
                    link="/cases"
                    linkLabel="Open cases"
                  />
                ) : (
                  <TenantScopeNotice />
                ))}
              {tab === "roles" &&
                (isActiveTenant ? (
                  <ScopedList
                    title="Roles available in active organization"
                    description="The RBAC service exposes roles for the current authorization context."
                    entries={roles.map((role) => ({
                      id: role.id,
                      name: role.name,
                      detail: role.description,
                      badge: role.isSystemRole ? "System" : "Custom",
                    }))}
                    link="/rbac/roles"
                    linkLabel="Open roles and permissions"
                  />
                ) : (
                  <TenantScopeNotice />
                ))}
              {tab === "activity" &&
                (isActiveTenant ? (
                  <div>
                    <p className="text-sm font-semibold">Recent activity · active organization</p>
                    <p className="mt-1 text-xs text-muted">
                      Audit history is tenant-scoped by the Audit Service.
                    </p>
                    {currentTenantActivity.length ? (
                      <ul className="mt-3 divide-y divide-border">
                        {currentTenantActivity.map((event) => (
                          <li key={event.id} className="flex flex-wrap items-center gap-3 py-3">
                            <Tag tone="muted">{event.resourceType}</Tag>
                            <span className="min-w-0 flex-1 text-sm font-medium">
                              {event.action}
                            </span>
                            <span className="text-xs text-muted">
                              {Number.isFinite(Date.parse(event.timestamp))
                                ? timeAgo(event.timestamp)
                                : "Time unavailable"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-4 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
                        No activity is available.
                      </p>
                    )}
                    <Link
                      to="/admin/activity"
                      className="mt-3 inline-block text-sm font-medium text-primary"
                    >
                      Open audit log
                    </Link>
                  </div>
                ) : (
                  <TenantScopeNotice />
                ))}
            </div>
          </section>
        </div>
      ) : (
        <p role="status" className="rounded-xl border border-border p-6 text-sm text-muted">
          Organization not found.
        </p>
      )}
    </DashboardLayout>
  );
}

function DetailFact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className="text-[10px] font-mono uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className={`mt-1 break-all text-sm ${mono ? "font-mono text-xs" : "font-medium"}`}>
        {value}
      </p>
    </div>
  );
}

function TenantScopeNotice() {
  return (
    <div role="status" className="rounded-lg border border-border bg-background p-5">
      <p className="text-sm font-semibold">Tenant-scoped details are not available here</p>
      <p className="mt-1 text-sm leading-6 text-muted">
        The existing service requires an authenticated organization context for this data. Use the
        organization selector if you are authorized to switch into this tenant; this page will not
        bypass that boundary.
      </p>
    </div>
  );
}

function ScopedList({
  title,
  description,
  entries,
  link,
  linkLabel,
}: {
  title: string;
  description: string;
  entries: { id: string; name: string; detail: string; badge: string }[];
  link: string;
  linkLabel: string;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-1 text-xs text-muted">{description}</p>
        </div>
        <Link to={link} className="text-xs font-medium text-primary hover:underline">
          {linkLabel}
        </Link>
      </div>
      {entries.length ? (
        <ul className="mt-3 divide-y divide-border">
          {entries.slice(0, 8).map((entry) => (
            <li key={entry.id} className="flex min-w-0 flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{entry.name}</span>
                <span className="block truncate text-xs text-muted">
                  {entry.detail || entry.id}
                </span>
              </span>
              <Tag tone="muted">{entry.badge}</Tag>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
          No records are available in this scope.
        </p>
      )}
    </div>
  );
}
