import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import { Field, Modal, PrimaryButton, Select, Tag, TextInput } from "@/components/bits";
import { useResolve, type User } from "@/lib/resolve-store";
import { newIdempotencyKey } from "@/services/backendApi";
import { useAuthorization } from "@/auth/context/AuthContext";

export const Route = createFileRoute("/users/")({ component: UsersPage });

function UsersPage() {
  const {
    users,
    teams,
    organizations,
    roles,
    userRoleAssignments,
    updateUserStatus,
    updateUser,
    createUser,
    ready,
  } = useResolve();
  const { currentUser, hasPermission, hasRole } = useAuthorization();
  const organizationSlug =
    organizations.find((organization) => organization.id === currentUser?.organizationId)?.slug ??
    "";
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [team, setTeam] = useState("all");
  const [selected, setSelected] = useState<User | null>(null);
  const [formStatus, setFormStatus] = useState<User["status"]>("active");
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState("role-standard-user");
  const [newTeam, setNewTeam] = useState("");
  const [sentInvitation, setSentInvitation] = useState<{
    email: string;
    organizationSlug: string;
  } | null>(null);
  const createIdempotencyKey = useRef(newIdempotencyKey());
  const rotateCreateKey = () => {
    createIdempotencyKey.current = newIdempotencyKey();
  };

  useEffect(() => {
    const firstRole = roles[0];
    if (firstRole && !roles.some((role) => role.id === newRole)) {
      setNewRole(firstRole.id);
    }
  }, [roles, newRole]);

  const teamById = new Map(teams.map((item) => [item.id, item]));
  const filtered = useMemo(
    () =>
      users.filter((user) => {
        if (
          !hasRole("role-platform-admin") &&
          currentUser?.organizationId &&
          user.organizationId !== currentUser.organizationId
        ) {
          return false;
        }
        if (status !== "all" && user.status !== status) return false;
        if (team !== "all" && user.teamId !== team) return false;
        const text = `${user.name} ${user.email} ${user.role}`.toLowerCase();
        return text.includes(query.toLowerCase());
      }),
    [users, status, team, query, currentUser, hasRole],
  );

  const roleName = (userId: string) => {
    const assignment = userRoleAssignments.find((item) => item.userId === userId);
    return roles.find((role) => role.id === assignment?.roleId)?.name ?? "No role assigned";
  };

  if (!ready) return null;

  return (
    <Shell
      breadcrumb={<Crumb parts={["Access & Identity", "Users"]} />}
      actions={
        hasPermission("users.create") ? (
          <PrimaryButton onClick={() => setCreateOpen(true)}>+ New user</PrimaryButton>
        ) : null
      }
    >
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <div className="rise">
          <h1 className="text-2xl font-bold tracking-tight">Users</h1>
          <p className="mt-1 text-sm text-muted">
            Manage tenant users, status and team membership.
          </p>
        </div>

        <div className="rise mt-5 flex flex-wrap gap-2">
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, email or role"
            className="min-w-[240px] flex-1"
          />
          <Select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </Select>
          <Select value={team} onChange={(event) => setTeam(event.target.value)}>
            <option value="all">All teams</option>
            {teams.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="rise mt-4 overflow-hidden rounded-xl border border-border bg-surface backdrop-blur-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((user) => (
                  <tr
                    key={user.id}
                    className="border-b border-border last:border-0 hover:bg-foreground/[0.025]"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{user.name}</div>
                      <div className="text-xs text-muted">{user.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Tag tone="primary">{roleName(user.id)}</Tag>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {user.teamId ? teamById.get(user.teamId)?.name : "No team"}
                    </td>
                    <td className="px-4 py-3">
                      <Tag tone={user.status === "active" ? "success" : "muted"}>
                        {user.status === "active" ? "ACTIVE" : "DISABLED"}
                      </Tag>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {hasPermission("users.edit") && (
                        <button
                          onClick={() => {
                            setSelected(user);
                            setFormStatus(user.status);
                            setFormName(user.name);
                            setFormEmail(user.email);
                          }}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10"
                        >
                          Manage
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 && (
            <div className="p-10 text-center text-sm text-muted">
              No users match the current filters.
            </div>
          )}
        </div>
      </div>

      <Modal open={createOpen} title="Create user" onClose={() => setCreateOpen(false)}>
        <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-5 text-muted">
          We&apos;ll email a one-time password setup link to this user. After setting a password,
          they can sign in with this email
          {organizationSlug ? (
            <>
              {" "}
              and organization slug{" "}
              <span className="font-mono text-foreground">{organizationSlug}</span>
            </>
          ) : null}
          .
        </p>
        <Field label="Full name">
          <TextInput
            value={newName}
            onChange={(event) => {
              rotateCreateKey();
              setNewName(event.target.value);
            }}
            placeholder="Morgan Price"
          />
        </Field>
        <Field label="Email">
          <TextInput
            type="email"
            value={newEmail}
            onChange={(event) => {
              rotateCreateKey();
              setNewEmail(event.target.value);
            }}
            placeholder="morgan.price@resolve.io"
          />
        </Field>
        <Field label="Role">
          <Select value={newRole} onChange={(event) => setNewRole(event.target.value)}>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Team">
          <Select
            value={newTeam}
            onChange={(event) => {
              rotateCreateKey();
              setNewTeam(event.target.value);
            }}
          >
            <option value="">No team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <button onClick={() => setCreateOpen(false)} className="px-3 py-2 text-sm text-muted">
            Cancel
          </button>
          <PrimaryButton
            disabled={!newName.trim() || !newEmail.includes("@")}
            onClick={() => {
              void createUser({
                name: newName.trim(),
                email: newEmail.trim(),
                roleId: newRole,
                status: "active",
                teamId: newTeam || null,
                idempotencyKey: createIdempotencyKey.current,
              })
                .then(() => {
                  setSentInvitation({ email: newEmail.trim(), organizationSlug });
                  setCreateOpen(false);
                  setNewName("");
                  setNewEmail("");
                  setNewTeam("");
                  createIdempotencyKey.current = newIdempotencyKey();
                })
                .catch(() => undefined);
            }}
          >
            Create user
          </PrimaryButton>
        </div>
      </Modal>

      <Modal
        open={!!sentInvitation}
        title="Invitation sent"
        onClose={() => setSentInvitation(null)}
      >
        {sentInvitation && (
          <>
            <p className="text-sm text-muted">
              A one-time password setup link was emailed to{" "}
              <span className="font-medium text-foreground">{sentInvitation.email}</span>.
            </p>
            <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-5 text-muted">
              After setting their password, they can sign in using this email and organization slug{" "}
              <span className="font-mono text-foreground">
                {sentInvitation.organizationSlug || "shown by your administrator"}
              </span>
              .
            </p>
            <div className="flex justify-end">
              <PrimaryButton onClick={() => setSentInvitation(null)}>Done</PrimaryButton>
            </div>
          </>
        )}
      </Modal>

      <Modal open={!!selected} title="Manage user" onClose={() => setSelected(null)}>
        {selected && (
          <>
            <Field label="Full name">
              <TextInput value={formName} onChange={(event) => setFormName(event.target.value)} />
            </Field>
            <Field label="Email">
              <TextInput
                type="email"
                value={formEmail}
                onChange={(event) => setFormEmail(event.target.value)}
              />
            </Field>
            <Field label="Status">
              <Select
                value={formStatus}
                onChange={(event) => setFormStatus(event.target.value as User["status"])}
              >
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSelected(null)} className="px-3 py-2 text-sm text-muted">
                Cancel
              </button>
              <PrimaryButton
                disabled={!formName.trim() || !formEmail.includes("@")}
                onClick={() => {
                  void (async () => {
                    try {
                      await updateUser(selected.id, {
                        name: formName.trim(),
                        email: formEmail.trim(),
                      });
                      if (formStatus !== selected.status) {
                        await updateUserStatus(selected.id, formStatus);
                      }
                      setSelected(null);
                    } catch (error) {
                      window.alert(
                        error instanceof Error ? error.message : "Unable to update user.",
                      );
                    }
                  })();
                }}
              >
                Save
              </PrimaryButton>
            </div>
          </>
        )}
      </Modal>
    </Shell>
  );
}
