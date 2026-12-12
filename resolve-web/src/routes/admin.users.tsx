import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { DashboardLayout } from "@/features/dashboards/DashboardLayout";
import { PlatformAdminGuard } from "@/features/platform-admin/PlatformAdminGuard";
import { useResolve } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";
import { Field, Select, Tag, TextInput } from "@/components/bits";

export const Route = createFileRoute("/admin/users")({ component: PlatformUsersPage });

function PlatformUsersPage() {
  return (
    <PlatformAdminGuard permission="users.view">
      <ActiveOrganizationUsers />
    </PlatformAdminGuard>
  );
}

function ActiveOrganizationUsers() {
  const { users, roles, userRoleAssignments, teams, organizations, selectedOrganizationId } =
    useResolve();
  const { currentUser, hasPermission } = useAuthorization();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 10;

  const activeOrganization =
    organizations.find((organization) => organization.id === currentUser?.organizationId) ??
    organizations.find((organization) => organization.id === selectedOrganizationId);

  const roleNameByUser = useCallback(
    (userId: string) => {
      const assignment = userRoleAssignments.find((item) => item.userId === userId);
      return roles.find((role) => role.id === assignment?.roleId)?.name ?? "No role assigned";
    },
    [roles, userRoleAssignments],
  );
  const filtered = useMemo(
    () =>
      users.filter((user) => {
        if (user.organizationId !== currentUser?.organizationId) return false;
        if (statusFilter && user.status !== statusFilter) return false;
        const roleName = roleNameByUser(user.id);
        if (roleFilter && roleName !== roleFilter) return false;
        const searchText = `${user.name} ${user.email} ${roleName}`.toLowerCase();
        return searchText.includes(query.trim().toLowerCase());
      }),
    [currentUser?.organizationId, query, roleFilter, statusFilter, users, roleNameByUser],
  );
  const totalPages = Math.ceil(filtered.length / pageSize);
  const visibleUsers = filtered.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <DashboardLayout
      area="Platform administration"
      title="User directory"
      description="Review users in the active organization and continue to the existing user-management workflow."
      actions={
        hasPermission("users.create") || hasPermission("users.edit") ? (
          <Link
            to="/users"
            className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Open user management
          </Link>
        ) : null
      }
    >
      <div className="space-y-4">
        <section className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <p className="text-sm font-semibold">
            {activeOrganization?.name ?? "Active organization"} · tenant-scoped users
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            The User-Team Service derives organization scope from the authenticated session. This
            directory does not combine or query user records across organizations.
          </p>
        </section>

        <section className="grid gap-3 rounded-xl border border-border bg-surface-solid p-4 sm:grid-cols-3">
          <Field label="Search">
            <TextInput
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Name, email, or role"
            />
          </Field>
          <Field label="Account status">
            <Select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </Select>
          </Field>
          <Field label="Role">
            <Select
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All roles</option>
              {Array.from(new Set(users.map((user) => roleNameByUser(user.id))))
                .sort((a, b) => a.localeCompare(b))
                .map((roleName) => (
                  <option key={roleName} value={roleName}>
                    {roleName}
                  </option>
                ))}
            </Select>
          </Field>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Users</h2>
              <p className="mt-0.5 text-xs text-muted">
                {filtered.length.toLocaleString()} loaded user records
              </p>
            </div>
            {hasPermission("users.view") && (
              <Link to="/users" className="text-xs font-medium text-primary hover:underline">
                Manage in existing user screen
              </Link>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-mono uppercase tracking-[0.14em] text-muted">
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Team</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Management</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((user) => (
                  <tr key={user.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium">{user.name}</p>
                      <p className="mt-0.5 text-xs text-muted">{user.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Tag tone="primary">{roleNameByUser(user.id)}</Tag>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {teams.find((team) => team.id === user.teamId)?.name ?? "No team"}
                    </td>
                    <td className="px-4 py-3">
                      <Tag tone={user.status === "active" ? "success" : "muted"}>
                        {user.status === "active" ? "Active" : "Disabled"}
                      </Tag>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {hasPermission("users.edit") && (
                        <Link
                          to="/users"
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Manage
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleUsers.length === 0 && (
            <div className="p-10 text-center text-sm text-muted">
              No users match the current filters.
            </div>
          )}
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <span className="text-xs text-muted">
              Page {totalPages ? page + 1 : 0} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
