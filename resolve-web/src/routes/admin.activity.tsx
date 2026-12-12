import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DashboardLayout } from "@/features/dashboards/DashboardLayout";
import { PlatformAdminGuard } from "@/features/platform-admin/PlatformAdminGuard";
import { useAuth } from "@/lib/auth-context";
import { useResolve } from "@/lib/resolve-store";
import { searchAudit, type AuditRecordDto } from "@/services/auditApi";
import { PrimaryButton, Select, TextInput, Tag } from "@/components/bits";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

export const Route = createFileRoute("/admin/activity")({ component: PlatformActivityPage });

function PlatformActivityPage() {
  return (
    <PlatformAdminGuard permission="audit.view">
      <TenantActivity />
    </PlatformAdminGuard>
  );
}

function TenantActivity() {
  const { accessToken } = useAuth();
  const { users, organizations, selectedOrganizationId } = useResolve();
  const [query, setQuery] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [actorId, setActorId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(0);
  const [records, setRecords] = useState<AuditRecordDto[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [totalEvents, setTotalEvents] = useState(0);
  const [selected, setSelected] = useState<AuditRecordDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const activeOrganization = organizations.find(
    (organization) => organization.id === selectedOrganizationId,
  );

  useEffect(() => {
    if (!accessToken) {
      setError("Your session has expired. Sign in again.");
      return;
    }

    const controller = new AbortController();
    const debounce = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      void searchAudit(
        {
          page,
          size: 25,
          sort: "timestamp,desc",
          ...(query.trim() ? { search: query.trim() } : {}),
          ...(actorId.trim() ? { actorId: actorId.trim() } : {}),
          ...(resourceType ? { resourceType: resourceType.toUpperCase() } : {}),
          ...(fromDate ? { from: new Date(`${fromDate}T00:00:00.000Z`).toISOString() } : {}),
          ...(toDate ? { to: new Date(`${toDate}T23:59:59.999Z`).toISOString() } : {}),
        },
        accessToken,
        controller.signal,
      )
        .then((response) => {
          setRecords(response.content);
          setTotalPages(response.totalPages);
          setTotalEvents(response.totalElements);
        })
        .catch((requestError: unknown) => {
          if (controller.signal.aborted) return;
          setError(
            requestError instanceof Error ? requestError.message : "Activity could not be loaded.",
          );
          setRecords([]);
          setTotalPages(0);
          setTotalEvents(0);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(debounce);
      controller.abort();
    };
  }, [accessToken, actorId, fromDate, page, query, resourceType, retry, toDate]);

  const actorName = (id: string | null) =>
    id ? (users.find((user) => user.id === id)?.name ?? id) : "System";

  return (
    <DashboardLayout
      area="Platform administration"
      title="Administrative activity"
      description="Search audit events visible in the active organization context."
    >
      <div className="space-y-4">
        <section className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <p className="text-sm font-semibold">
            Tenant-scoped activity · {activeOrganization?.name ?? "active organization"}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            The Audit Service enforces the active organization boundary. A platform-wide audit feed
            is not available in the current API, so events from other organizations are not queried
            or inferred here.
          </p>
        </section>

        <section className="grid gap-3 rounded-xl border border-border bg-surface-solid p-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Search
            </span>
            <TextInput
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Actor, action, or details"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Resource type
            </span>
            <Select
              value={resourceType}
              onChange={(event) => {
                setResourceType(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All resource types</option>
              {["organization", "user", "team", "role", "case", "task", "approval", "document"].map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </Select>
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              Actor
            </span>
            <Select
              value={actorId}
              onChange={(event) => {
                setActorId(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All actors</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">
              From
            </span>
            <TextInput
              type="date"
              value={fromDate}
              max={toDate || undefined}
              onChange={(event) => {
                setFromDate(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">To</span>
            <TextInput
              type="date"
              value={toDate}
              min={fromDate || undefined}
              onChange={(event) => {
                setToDate(event.target.value);
                setPage(0);
              }}
            />
          </label>
        </section>

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm"
          >
            <span>{error}</span>
            <PrimaryButton type="button" onClick={() => setRetry((value) => value + 1)}>
              Retry
            </PrimaryButton>
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Audit events</h2>
              <p className="mt-0.5 text-xs text-muted">
                {totalEvents.toLocaleString()} matching events · server-paginated
              </p>
            </div>
          </div>
          <div className="divide-y divide-border">
            {records.map((record) => (
              <button
                type="button"
                key={record.id}
                onClick={() => setSelected(record)}
                className="grid w-full gap-2 px-4 py-3 text-left hover:bg-foreground/[0.025] sm:grid-cols-[150px_130px_1fr_auto] sm:items-center"
              >
                <span>
                  <span className="block text-sm font-medium">{actorName(record.actorId)}</span>
                  <span className="mt-0.5 block font-mono text-[10px] text-muted">
                    {Number.isFinite(Date.parse(record.timestamp))
                      ? new Date(record.timestamp).toLocaleString()
                      : "Time unavailable"}
                  </span>
                </span>
                <Tag tone="primary">{record.resourceType}</Tag>
                <span className="text-sm">
                  <span className="block font-medium">{record.action}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {record.caseId ? `Case ${record.caseId}` : `Resource ${record.resourceId}`}
                  </span>
                </span>
                <span className="text-xs font-medium text-primary">Details →</span>
              </button>
            ))}
            {!loading && !error && records.length === 0 && (
              <p className="p-10 text-center text-sm text-muted">
                No audit events match the current filters.
              </p>
            )}
            {loading && records.length === 0 && (
              <p role="status" className="p-10 text-center text-sm text-muted">
                Loading audit events…
              </p>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <span className="text-xs text-muted">
              Page {totalPages ? page + 1 : 0} of {totalPages}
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
                disabled={loading || page + 1 >= totalPages}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <SheetContent className="overflow-y-auto bg-surface-solid p-6">
          <SheetTitle>Audit event details</SheetTitle>
          <SheetDescription>Tenant-scoped event · sensitive fields are redacted.</SheetDescription>
          {selected && (
            <dl className="mt-5 space-y-4 text-sm">
              <Detail label="Actor" value={actorName(selected.actorId)} />
              <Detail label="Action" value={selected.action} />
              <Detail label="Resource type" value={selected.resourceType} />
              <Detail label="Resource ID" value={selected.resourceId} />
              <Detail label="Case ID" value={selected.caseId || "—"} />
              <Detail
                label="Timestamp"
                value={
                  Number.isFinite(Date.parse(selected.timestamp))
                    ? new Date(selected.timestamp).toLocaleString()
                    : "Unavailable"
                }
              />
              <div>
                <dt className="text-xs font-medium text-muted">Details</dt>
                <dd className="mt-2 overflow-auto rounded-lg border border-border bg-background p-3">
                  <pre className="whitespace-pre-wrap break-words font-mono text-xs">
                    {safeAuditDetails(selected.details)}
                  </pre>
                </dd>
              </div>
            </dl>
          )}
        </SheetContent>
      </Sheet>
    </DashboardLayout>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 break-all">{value}</dd>
    </div>
  );
}

function safeAuditDetails(details: unknown): string {
  let value = details;
  if (typeof details === "string") {
    try {
      value = JSON.parse(details) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError) return "Unstructured audit details are hidden.";
      throw error;
    }
  }
  return JSON.stringify(redactAuditValue(value), null, 2) ?? "No details available.";
}

function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      /password|token|secret|authorization|cookie|credential|private.?key/i.test(key)
        ? "[REDACTED]"
        : redactAuditValue(child),
    ]),
  );
}
