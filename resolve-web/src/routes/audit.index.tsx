import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import { PrimaryButton, Select, Tag, TextInput } from "@/components/bits";
import { timeAgo, useResolve, type AuditEvent } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";
import { useAuth } from "@/lib/auth-context";
import { searchAudit } from "@/services/auditApi";

export const Route = createFileRoute("/audit/")({ component: AuditPage });

export default function AuditPage() {
  const { users, ready } = useResolve();
  const { canAccessCase, hasRole } = useAuthorization();
  const { accessToken } = useAuth();
  const [query, setQuery] = useState("");
  const [resource, setResource] = useState("all");
  const [actorId, setActorId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!ready) return;
    if (!accessToken) {
      setLoadError("Your session has expired. Sign in again.");
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void searchAudit(
      {
        page,
        size: 50,
        sort: "timestamp,desc",
        ...(query.trim() ? { search: query.trim() } : {}),
        ...(actorId ? { actorId } : {}),
        ...(resource !== "all" ? { resourceType: resource.toUpperCase() } : {}),
        ...(fromDate ? { from: new Date(`${fromDate}T00:00:00.000Z`).toISOString() } : {}),
        ...(toDate ? { to: new Date(`${toDate}T23:59:59.999Z`).toISOString() } : {}),
      },
      accessToken,
      controller.signal,
    )
      .then((response) => {
        setEvents(
          response.content.map((record) => ({
            id: record.id,
            caseId: record.caseId ?? "",
            actor:
              users.find((user) => user.id === record.actorId)?.name ||
              record.actorId ||
              "System",
            action: record.action,
            resourceType: record.resourceType.toLowerCase() as AuditEvent["resourceType"],
            resourceId: record.resourceId,
            details:
              typeof record.details === "string"
                ? record.details
                : JSON.stringify(record.details ?? ""),
            timestamp: record.timestamp,
          })),
        );
        setTotalPages(response.totalPages);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(error instanceof Error ? error.message : "Unable to load audit events.");
        setEvents([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, actorId, fromDate, page, query, ready, reloadTick, resource, toDate, users]);

  const visibleEvents = useMemo(
    () =>
      events.filter((event) => {
        if (event.caseId && !canAccessCase(event.caseId)) return false;
        return (
          Boolean(event.caseId) ||
          hasRole("role-platform-admin") ||
          hasRole("role-org-admin") ||
          hasRole("role-auditor")
        );
      }),
    [events, canAccessCase, hasRole],
  );

  if (!ready) return null;

  return (
    <Shell breadcrumb={<Crumb parts={["Security & Compliance", "Audit"]} />}>
      <div className="mx-auto max-w-[1100px] px-6 py-6">
        <div className="rise">
          <h1 className="text-2xl font-bold tracking-tight">Audit Log</h1>
          <p className="mt-1 text-sm text-muted">
            Immutable activity recorded by the Audit Service across Resolve resources.
          </p>
        </div>
        <div className="rise mt-5 flex flex-wrap gap-2">
          <TextInput
            value={query}
            onChange={(event) => {
              setPage(0);
              setQuery(event.target.value);
            }}
            placeholder="Search actor, action or details"
            className="min-w-[240px] flex-1"
          />
          <Select
            value={resource}
            onChange={(event) => {
              setPage(0);
              setResource(event.target.value);
            }}
          >
            <option value="all">All resource types</option>
            {["case", "task", "approval", "document", "organization", "user", "team"].map(
              (value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ),
            )}
          </Select>
          <Select
            value={actorId}
            onChange={(event) => {
              setPage(0);
              setActorId(event.target.value);
            }}
            aria-label="Filter by actor"
            className="min-w-[180px]"
          >
            <option value="">All actors</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </Select>
          <TextInput
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(event) => {
              setPage(0);
              setFromDate(event.target.value);
            }}
            aria-label="From date"
            className="w-auto"
          />
          <TextInput
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(event) => {
              setPage(0);
              setToDate(event.target.value);
            }}
            aria-label="To date"
            className="w-auto"
          />
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="divide-y divide-border">
            {visibleEvents.map((event) => (
              <div
                key={event.id}
                className="grid gap-3 px-4 py-3 sm:grid-cols-[150px_150px_1fr_auto]"
              >
                <div>
                  <p className="text-sm font-medium">{event.actor}</p>
                  <p className="font-mono text-[10px] text-muted">{timeAgo(event.timestamp)}</p>
                </div>
                <Tag tone="primary">{event.resourceType.toUpperCase()}</Tag>
                <div>
                  <p className="text-sm font-medium">{event.action}</p>
                  <p className="mt-0.5 text-xs text-muted">{event.details}</p>
                </div>
                <span className="font-mono text-[10px] text-muted">
                  {event.resourceId.slice(0, 8)}
                </span>
              </div>
            ))}
          </div>
          {loading && (
            <div className="p-6 text-center text-sm text-muted">Loading audit events...</div>
          )}
          {loadError && (
            <div className="p-6 text-center text-sm text-danger">
              <p>{loadError}</p>
              <PrimaryButton className="mt-3" onClick={() => setReloadTick((value) => value + 1)}>
                Retry
              </PrimaryButton>
            </div>
          )}
          {!loading && !loadError && visibleEvents.length === 0 && (
            <div className="p-10 text-center text-sm text-muted">
              No audit events match the current filters.
            </div>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-muted">
          <span>
            Page {totalPages === 0 ? 0 : page + 1} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              className="rounded border border-border px-3 py-1.5 disabled:opacity-40"
              disabled={loading || page === 0}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>
            <button
              className="rounded border border-border px-3 py-1.5 disabled:opacity-40"
              disabled={loading || page + 1 >= totalPages}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </Shell>
  );
}
