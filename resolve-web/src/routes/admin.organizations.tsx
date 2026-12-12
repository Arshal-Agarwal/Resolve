import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DashboardLayout } from "@/features/dashboards/DashboardLayout";
import { PlatformAdminGuard } from "@/features/platform-admin/PlatformAdminGuard";
import { listPlatformOrganizations, type PlatformOrganization } from "@/services/platformAdminApi";
import { newIdempotencyKey } from "@/services/backendApi";
import { useAuth } from "@/lib/auth-context";
import { useResolve } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";
import { Field, Modal, PrimaryButton, Select, Tag, TextInput } from "@/components/bits";

export const Route = createFileRoute("/admin/organizations")({
  component: PlatformOrganizationsPage,
});

function PlatformOrganizationsPage() {
  return (
    <PlatformAdminGuard permission="organizations.view">
      <OrganizationDirectory />
    </PlatformAdminGuard>
  );
}

function OrganizationDirectory() {
  const { accessToken } = useAuth();
  const { createOrganization, updateOrganization, updateOrganizationStatus, busyAction } =
    useResolve();
  const { hasPermission } = useAuthorization();
  const [page, setPage] = useState(0);
  const [nameFilter, setNameFilter] = useState("");
  const [slugFilter, setSlugFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("createdAt,desc");
  const [result, setResult] = useState<{
    content: PlatformOrganization[];
    totalElements: number;
    totalPages: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<PlatformOrganization | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<PlatformOrganization | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const createKey = useRef(newIdempotencyKey());

  const rotateCreateKey = () => {
    createKey.current = newIdempotencyKey();
  };

  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      setLoadError("Your session has expired. Sign in again.");
      return;
    }

    const controller = new AbortController();
    const debounce = window.setTimeout(() => {
      setLoading(true);
      setLoadError(null);
      void listPlatformOrganizations(
        accessToken,
        {
          page,
          size: 20,
          ...(nameFilter.trim() ? { name: nameFilter.trim() } : {}),
          ...(slugFilter.trim() ? { slug: slugFilter.trim() } : {}),
          ...(statusFilter ? { status: statusFilter as PlatformOrganization["status"] } : {}),
          sort,
        },
        controller.signal,
      )
        .then((response) =>
          setResult({
            content: response.content,
            totalElements: response.totalElements,
            totalPages: response.totalPages,
          }),
        )
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setLoadError(
            error instanceof Error ? error.message : "Organizations could not be loaded.",
          );
          setResult(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(debounce);
      controller.abort();
    };
  }, [accessToken, page, nameFilter, slugFilter, statusFilter, sort, retry]);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setSlug("");
    setAdminEmail("");
    setMutationError(null);
    rotateCreateKey();
    setCreateOpen(true);
  };

  const openEdit = (organization: PlatformOrganization) => {
    setEditing(organization);
    setName(organization.name);
    setSlug(organization.slug);
    setAdminEmail("");
    setMutationError(null);
    setCreateOpen(true);
  };

  const saveOrganization = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMutationError(null);
    try {
      if (editing) {
        await updateOrganization(editing.id, { name: name.trim(), slug: slug.trim() });
      } else {
        if (!adminEmail.trim()) {
          setMutationError("An initial administrator email is required.");
          return;
        }
        await createOrganization({
          name: name.trim(),
          slug: slug.trim(),
          initialAdministratorEmail: adminEmail.trim(),
          idempotencyKey: createKey.current,
        });
        rotateCreateKey();
      }
      setCreateOpen(false);
      setPage(0);
      setRetry((value) => value + 1);
    } catch (error) {
      setMutationError(
        error instanceof Error ? error.message : "The organization could not be saved.",
      );
    }
  };

  const changeStatus = async () => {
    if (!statusTarget) return;
    const target = statusTarget;
    const status = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setStatusError(null);
    try {
      await updateOrganizationStatus(target.id, status);
      setStatusTarget(null);
      setRetry((value) => value + 1);
    } catch (error) {
      setStatusError(
        error instanceof Error ? error.message : "The organization status could not be changed.",
      );
    }
  };

  const canCreate = hasPermission("organizations.create");
  const canEdit = hasPermission("organizations.edit");

  return (
    <DashboardLayout
      area="Platform administration"
      title="Organizations"
      description="Search and manage organizations using the platform-authorized Organization Service."
      actions={
        canCreate ? (
          <PrimaryButton type="button" onClick={openCreate}>
            Create organization
          </PrimaryButton>
        ) : null
      }
    >
      <div className="space-y-4">
        <section className="grid gap-3 rounded-xl border border-border bg-surface-solid p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_170px_190px]">
          <Field label="Organization name contains">
            <TextInput
              value={nameFilter}
              onChange={(event) => {
                setNameFilter(event.target.value);
                setPage(0);
              }}
              placeholder="Search by name"
              type="search"
            />
          </Field>
          <Field label="Organization slug contains">
            <TextInput
              value={slugFilter}
              onChange={(event) => {
                setSlugFilter(event.target.value);
                setPage(0);
              }}
              placeholder="Search by slug"
              type="search"
            />
          </Field>
          <Field label="Status">
            <Select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          </Field>
          <Field label="Sort">
            <Select
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(0);
              }}
            >
              <option value="createdAt,desc">Recently created</option>
              <option value="createdAt,asc">Oldest created</option>
              <option value="name,asc">Name A–Z</option>
              <option value="name,desc">Name Z–A</option>
              <option value="slug,asc">Slug A–Z</option>
              <option value="status,asc">Status</option>
            </Select>
          </Field>
        </section>

        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="rounded-lg border border-border px-3 py-1.5 font-medium hover:bg-foreground/5"
            >
              Retry
            </button>
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Organization directory</h2>
              <p className="mt-0.5 text-xs text-muted">
                {result ? `${result.totalElements.toLocaleString()} organizations` : "Loading"}
                {" · server-paginated"}
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-mono uppercase tracking-[0.14em] text-muted">
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Slug</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading
                  ? Array.from({ length: 5 }, (_, index) => (
                      <tr key={index} className="border-b border-border">
                        <td colSpan={5} className="px-4 py-4">
                          <div className="h-4 animate-pulse rounded bg-foreground/5" />
                        </td>
                      </tr>
                    ))
                  : result?.content.map((organization) => (
                      <tr
                        key={organization.id}
                        className="border-b border-border last:border-0 hover:bg-foreground/[0.025]"
                      >
                        <td className="px-4 py-3">
                          <Link
                            to="/admin/organizations/$id"
                            params={{ id: organization.id }}
                            className="font-medium text-primary hover:underline"
                          >
                            {organization.name}
                          </Link>
                          <p className="mt-0.5 font-mono text-[10px] text-muted">
                            {organization.id}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted">
                          {organization.slug}
                        </td>
                        <td className="px-4 py-3">
                          <Tag tone={organization.status === "ACTIVE" ? "success" : "danger"}>
                            {organization.status}
                          </Tag>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">
                          {Number.isFinite(Date.parse(organization.createdAt))
                            ? new Date(organization.createdAt).toLocaleDateString()
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-2">
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(organization)}
                                  className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-foreground/5"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStatusError(null);
                                    setStatusTarget(organization);
                                  }}
                                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${organization.status === "ACTIVE" ? "border-danger/30 text-danger hover:bg-danger/5" : "border-border hover:bg-foreground/5"}`}
                                >
                                  {organization.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          {!loading && !loadError && result?.content.length === 0 && (
            <div className="p-10 text-center">
              <p className="text-sm font-medium">No organizations found</p>
              <p className="mt-1 text-xs text-muted">Try changing or clearing the filters.</p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
            <span className="text-xs text-muted">
              Page {result?.totalPages ? page + 1 : 0} of {result?.totalPages ?? 0}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading || page === 0}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={loading || !result || page + 1 >= result.totalPages}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={createOpen}
        title={editing ? "Edit organization" : "Create organization"}
        onClose={() => {
          setCreateOpen(false);
          setMutationError(null);
        }}
      >
        <form onSubmit={(event) => void saveOrganization(event)} className="space-y-3">
          <Field label="Organization name">
            <TextInput
              required
              maxLength={255}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!editing) rotateCreateKey();
              }}
              placeholder="Example: Resolve Operations"
              autoFocus
            />
          </Field>
          <Field label="Organization slug">
            <TextInput
              required
              maxLength={100}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                if (!editing) rotateCreateKey();
              }}
              placeholder="resolve-operations"
              className="font-mono"
            />
          </Field>
          {!editing && (
            <Field label="Initial administrator email">
              <TextInput
                required
                type="email"
                value={adminEmail}
                onChange={(event) => {
                  setAdminEmail(event.target.value);
                  rotateCreateKey();
                }}
                placeholder="admin@example.com"
              />
            </Field>
          )}
          {mutationError && (
            <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
              {mutationError}
            </p>
          )}
          <p className="text-xs leading-5 text-muted">
            {editing
              ? "Changes are validated and audited by the Organization Service."
              : "The Organization Service provisions the initial administrator and records the organization creation event."}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-foreground/5"
            >
              Cancel
            </button>
            <PrimaryButton
              type="submit"
              disabled={
                busyAction !== null ||
                !name.trim() ||
                !slug.trim() ||
                (!editing && !adminEmail.includes("@"))
              }
            >
              {busyAction ? "Saving…" : editing ? "Save changes" : "Create organization"}
            </PrimaryButton>
          </div>
        </form>
      </Modal>

      <Modal
        open={statusTarget !== null}
        title={
          statusTarget?.status === "ACTIVE" ? "Suspend organization?" : "Reactivate organization?"
        }
        onClose={() => {
          setStatusTarget(null);
          setStatusError(null);
        }}
      >
        <p className="text-sm leading-6 text-muted">
          {statusTarget?.status === "ACTIVE"
            ? `Suspending ${statusTarget.name} blocks access for that organization.`
            : `Reactivating ${statusTarget?.name ?? "this organization"} requires completed administrator provisioning.`}
        </p>
        {statusError && (
          <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
            {statusError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setStatusTarget(null)}
            className="rounded-lg px-3 py-2 text-sm text-muted hover:bg-foreground/5"
          >
            Cancel
          </button>
          <PrimaryButton
            type="button"
            className={statusTarget?.status === "ACTIVE" ? "bg-danger ring-danger/30" : ""}
            disabled={busyAction !== null}
            onClick={() => void changeStatus()}
          >
            {busyAction ? "Saving…" : statusTarget?.status === "ACTIVE" ? "Suspend" : "Reactivate"}
          </PrimaryButton>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
