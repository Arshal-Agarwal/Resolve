import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Crumb, Shell } from "@/components/Shell";
import { Tag } from "@/components/bits";
import { statusLabel, timeAgo } from "@/lib/resolve-store";
import { useAuth } from "@/lib/auth-context";
import {
  getDashboardSummary,
  type DashboardCaseStatus,
  type DashboardFailureReason,
  type DashboardSummary,
  type ServiceState,
} from "@/services/dashboardService";

export const Route = createFileRoute("/app")({
  head: () => ({
    meta: [
      { title: "Dashboard — Resolve" },
      {
        name: "description",
        content: "Operations dashboard with case stats, charts and recent activity.",
      },
    ],
  }),
  component: DashboardPage,
});

function StatCard({
  label,
  value,
  sublabel,
  tone,
  delay,
}: {
  label: string;
  value: number | string;
  sublabel: string;
  tone: "primary" | "success" | "warn" | "danger";
  delay: number;
}) {
  const tones: Record<string, string> = {
    primary: "text-primary",
    success: "text-success",
    warn: "text-warn",
    danger: "text-danger",
  };
  return (
    <div
      className="rise rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
      style={{ animationDelay: `${delay}ms` }}
    >
      <p className="text-[10px] font-mono uppercase tracking-[0.15em] text-muted">{label}</p>
      <p className={`text-3xl font-bold tracking-tight mt-1 ${tones[tone]}`}>{value}</p>
      <p className="text-[11px] text-muted mt-0.5">{sublabel}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: DashboardCaseStatus }) {
  const tones: Record<string, "primary" | "warn" | "danger" | "success"> = {
    open: "primary",
    in_review: "warn",
    blocked: "danger",
    resolved: "success",
  };
  return <Tag tone={tones[status] ?? "primary"}>{statusLabel[status]}</Tag>;
}

function diagnosticLabel(
  status: "available" | "restricted" | ServiceState,
  failureReason?: DashboardFailureReason,
  upstreamStatus?: number,
) {
  if (status === "restricted" || failureReason === "permission_denied") {
    return "restricted (permission denied)";
  }
  if (failureReason === "upstream_error" && upstreamStatus !== undefined) {
    return `${status} (upstream HTTP ${upstreamStatus})`;
  }
  if (failureReason === "invalid_response") return `${status} (invalid response)`;
  if (failureReason === "unavailable") return `${status} (service unreachable)`;
  return status;
}

function displaySourceName(name: string) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function DashboardPage() {
  const { accessToken, status } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (status !== "authenticated" || !accessToken) {
      setLoading(false);
      setSummary(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getDashboardSummary(accessToken, controller.signal)
      .then(setSummary)
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Dashboard information could not be loaded.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, status]);

  if (status === "checking" || loading) {
    return (
      <Shell breadcrumb={<Crumb parts={["Workspace", "Dashboard"]} />}>
        <div className="px-6 py-6 text-sm text-muted" role="status">
          Loading dashboard...
        </div>
      </Shell>
    );
  }
  if (status !== "authenticated") return null;

  const cases = summary?.cases ?? null;
  const openCases = cases?.byStatus.open ?? null;
  const reviewCases = cases?.byStatus.in_review ?? null;
  const blockedCases = cases?.byStatus.blocked ?? null;
  const resolvedCases = cases?.byStatus.resolved ?? null;
  const pendingApprovals = summary?.pendingApprovals ?? null;
  const activeWorkflows = summary?.activeWorkflows ?? null;
  const activeUsers = summary?.activeUsers ?? null;
  const teams = summary?.teams ?? null;
  const unreadNotifications = summary?.unreadNotifications ?? null;
  const documents = summary?.documents.total ?? null;
  const pendingDocuments = summary?.documents.byScanStatus.pending ?? null;
  const recentActivity = summary?.recentActivity ?? [];
  const recentCases = cases?.recent ?? [];

  // status breakdown for the mini bar chart
  const statusData = [
    { label: "Open", count: openCases ?? 0, color: "bg-primary" },
    { label: "In Review", count: reviewCases ?? 0, color: "bg-warn" },
    { label: "Blocked", count: blockedCases ?? 0, color: "bg-danger" },
    { label: "Resolved", count: resolvedCases ?? 0, color: "bg-success" },
  ];
  const totalStatus = statusData.reduce((s, d) => s + d.count, 0) || 1;

  const highP = cases?.byPriority.high ?? null;
  const medP = cases?.byPriority.medium ?? null;
  const lowP = cases?.byPriority.low ?? null;
  const unavailableSources =
    summary?.sources.filter((source) => source.status !== "available") ?? [];
  const unhealthyServices =
    summary?.services.services.filter((service) => service.status !== "operational") ?? [];
  const dashboardIssues = [
    ...unavailableSources.map(
      (source) =>
        `${displaySourceName(source.name)}: ${diagnosticLabel(source.status, source.failureReason, source.upstreamStatus)}`,
    ),
    ...unhealthyServices.map(
      (service) =>
        `${displaySourceName(service.name)} service: ${diagnosticLabel(service.status, service.failureReason, service.upstreamStatus)}`,
    ),
  ];

  return (
    <Shell breadcrumb={<Crumb parts={["Workspace", "Dashboard"]} />}>
      <div className="px-6 py-6 max-w-[1100px]">
        <div className="rise">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
              <p className="mt-1 text-sm text-muted">
                Operations overview across Resolve workflows, cases and identity.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div
            className="mt-4 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
            role="alert"
          >
            {error}
          </div>
        )}
        {summary &&
          (!summary.complete || unavailableSources.length > 0 || unhealthyServices.length > 0) && (
            <div
              className="mt-4 rounded-lg border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn"
              role="status"
            >
              <p>
                Some dashboard information is unavailable or restricted. Counts are not shown as
                zero when a source cannot be reached.
              </p>
              {dashboardIssues.length > 0 ? (
                <ul className="mt-2 list-inside list-disc">
                  {dashboardIssues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2">A service readiness check is incomplete; see service status.</p>
              )}
            </div>
          )}

        {/* Stat cards */}
        <div
          className="rise mt-6 grid grid-cols-2 gap-3 md:grid-cols-4"
          style={{ animationDelay: "40ms" }}
        >
          <StatCard
            label="Total cases"
            value={cases?.total ?? "—"}
            sublabel={`${activeWorkflows ?? "—"} active workflows`}
            tone="primary"
            delay={40}
          />
          <StatCard
            label="Open"
            value={openCases ?? "—"}
            sublabel={`${reviewCases ?? "—"} in review`}
            tone="warn"
            delay={80}
          />
          <StatCard
            label="Blocked"
            value={blockedCases ?? "—"}
            sublabel={`${pendingApprovals ?? "—"} pending approvals`}
            tone="danger"
            delay={120}
          />
          <StatCard
            label="Resolved"
            value={resolvedCases ?? "—"}
            sublabel="Total resolved cases"
            tone="success"
            delay={160}
          />
          <StatCard
            label="Active users"
            value={activeUsers ?? "—"}
            sublabel={`${teams ?? "—"} teams`}
            tone="primary"
            delay={200}
          />
          <StatCard
            label="Approvals"
            value={pendingApprovals ?? "—"}
            sublabel="Pending decisions"
            tone="warn"
            delay={240}
          />
          <StatCard
            label="Documents"
            value={documents ?? "—"}
            sublabel={`${pendingDocuments ?? "—"} awaiting scan`}
            tone="success"
            delay={280}
          />
          <StatCard
            label="Notifications"
            value={unreadNotifications ?? "—"}
            sublabel="Unread"
            tone="danger"
            delay={320}
          />
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Status breakdown */}
          <div
            className="rise rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "200ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Cases by Status
            </div>
            <div className="space-y-3">
              {cases ? (
                statusData.map((s) => (
                  <div key={s.label}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium">{s.label}</span>
                      <span className="font-mono text-muted">{s.count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-foreground/5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${s.color} transition-all`}
                        style={{ width: `${(s.count / totalStatus) * 100}%` }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted">Case status data is unavailable.</p>
              )}
            </div>
          </div>

          {/* Priority breakdown */}
          <div
            className="rise rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "260ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Cases by Priority
            </div>
            <div className="flex items-center gap-6 justify-center py-2">
              <div className="text-center">
                <p className="text-3xl font-bold text-danger">{highP ?? "—"}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted mt-1">
                  High
                </p>
              </div>
              <div className="w-px h-12 bg-border" />
              <div className="text-center">
                <p className="text-3xl font-bold text-warn">{medP ?? "—"}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted mt-1">
                  Medium
                </p>
              </div>
              <div className="w-px h-12 bg-border" />
              <div className="text-center">
                <p className="text-3xl font-bold text-muted">{lowP ?? "—"}</p>
                <p className="text-[10px] font-mono uppercase tracking-wider text-muted mt-1">
                  Low
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 mt-3">
              <div
                className="h-1.5 flex-1 rounded-l-full bg-danger"
                style={{ flex: highP ?? 0.001 }}
              />
              <div className="h-1.5 flex-1 rounded-none bg-warn" style={{ flex: medP ?? 0.001 }} />
              <div
                className="h-1.5 flex-1 rounded-r-full bg-muted/40"
                style={{ flex: lowP ?? 0.001 }}
              />
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div
            className="rise rounded-xl border border-border bg-surface p-4 backdrop-blur-xl"
            style={{ animationDelay: "300ms" }}
          >
            <div className="mb-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
              <span className="size-1.5 animate-pulse rounded-full bg-success" /> Identity & Access
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-xl font-bold">{activeUsers ?? "—"}</p>
                <p className="text-[10px] text-muted">Users</p>
              </div>
              <div>
                <p className="text-xl font-bold">{teams ?? "—"}</p>
                <p className="text-[10px] text-muted">Teams</p>
              </div>
            </div>
          </div>

          <div
            className="rise rounded-xl border border-border bg-surface p-4 backdrop-blur-xl"
            style={{ animationDelay: "340ms" }}
          >
            <div className="mb-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" /> Security & Audit
            </div>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-3xl font-bold text-primary">{summary?.auditEventCount ?? "—"}</p>
                <p className="mt-0.5 text-[10px] text-muted">Recorded events</p>
              </div>
              <Link to="/cases" className="text-xs font-medium text-primary">
                Case timeline
              </Link>
            </div>
          </div>

          <div
            className="rise rounded-xl border border-border bg-surface p-4 backdrop-blur-xl"
            style={{ animationDelay: "380ms" }}
          >
            <div className="mb-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.15em] text-muted">
              <span className="size-1.5 animate-pulse rounded-full bg-warn" /> Service state
            </div>
            <div className="space-y-1.5">
              {summary?.services.services.map((service) => (
                <div key={service.name} className="flex items-center gap-2 text-xs">
                  <span
                    className={`size-1.5 rounded-full ${service.status === "operational" ? "bg-success" : service.status === "degraded" ? "bg-warn" : "bg-danger"}`}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {service.name.replace(/([A-Z])/g, " $1")}
                  </span>
                  <span className="font-mono text-[9px] uppercase text-muted">
                    {service.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent activity + recent cases */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Recent activity */}
          <div
            className="rise rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "320ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Recent Activity
            </div>
            <div className="space-y-0">
              {recentActivity.map((ae) => (
                <div
                  key={ae.id}
                  className="flex items-start gap-3 py-2 border-b border-border last:border-0"
                >
                  <div className="size-6 rounded-full bg-foreground/5 grid place-items-center shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-muted">
                      {(ae.actorId || "system")
                        .split(" ")
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <span className="font-medium">{ae.actorId || "System"}</span>{" "}
                      <span className="text-muted">{ae.action.toLowerCase()}</span>
                    </p>
                    <p className="text-[11px] text-muted truncate">{ae.details}</p>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">
                    {timeAgo(ae.timestamp)}
                  </span>
                </div>
              ))}
              {summary?.recentActivity === null && (
                <p className="py-4 text-sm text-muted">Activity is unavailable.</p>
              )}
              {summary?.recentActivity?.length === 0 && (
                <p className="py-4 text-sm text-muted">No recent activity.</p>
              )}
            </div>
          </div>

          {/* Recent cases */}
          <div
            className="rise rounded-xl bg-surface backdrop-blur-xl border border-border p-4"
            style={{ animationDelay: "380ms" }}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.15em] text-muted mb-3">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" /> Recent Cases
            </div>
            <div className="space-y-0">
              {recentCases.map((c) => {
                return (
                  <Link
                    key={c.id}
                    to="/cases/$id"
                    params={{ id: c.id }}
                    className="flex items-center gap-3 py-2 border-b border-border last:border-0 hover:bg-foreground/5 -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <span className="text-xs font-mono text-muted shrink-0 w-20">{c.ref}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{c.title}</p>
                      <p className="text-[11px] text-muted">
                        {c.workflowId
                          ? `Workflow ${c.workflowId.slice(0, 8)}`
                          : "No linked workflow"}
                      </p>
                    </div>
                    <StatusBadge status={c.status} />
                  </Link>
                );
              })}
              {summary?.cases === null && (
                <p className="py-4 text-sm text-muted">Recent cases are unavailable.</p>
              )}
              {summary?.cases && summary.cases.recent.length === 0 && (
                <p className="py-4 text-sm text-muted">No accessible cases.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Shell>
  );
}
