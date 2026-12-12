import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { Activity, Building2, CircleCheck, Clock3, Server, ShieldCheck, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { isLocalDashboardPreview } from "@/features/platform-admin/localDemo";
import { Tag } from "@/components/bits";

export const Route = createFileRoute("/admin-demo")({ component: LocalAdminDemoPage });

const sampleOrganizations = [
  { name: "Northstar Research", status: "Active", users: 128, cases: 342 },
  { name: "Cedar Financial", status: "Active", users: 86, cases: 219 },
  { name: "Juniper Health Group", status: "Active", users: 64, cases: 174 },
  { name: "Summit Operations", status: "Paused", users: 42, cases: 91 },
];

const sampleActivity = [
  { action: "Organization settings updated", actor: "Alex Morgan", time: "12 minutes ago" },
  { action: "New organization created", actor: "Jordan Lee", time: "48 minutes ago" },
  { action: "Administrator invited", actor: "Taylor Reed", time: "2 hours ago" },
];

const sampleGrowth = [
  { month: "Jul", organizations: 18 },
  { month: "Aug", organizations: 22 },
  { month: "Sep", organizations: 25 },
  { month: "Oct", organizations: 31 },
  { month: "Nov", organizations: 35 },
  { month: "Dec", organizations: 41 },
];

const sampleServices = [
  { name: "Authentication", status: "Operational", latency: "42 ms", checked: "A moment ago" },
  { name: "RBAC", status: "Operational", latency: "38 ms", checked: "A moment ago" },
  { name: "Organization", status: "Operational", latency: "51 ms", checked: "A moment ago" },
  { name: "Audit", status: "Degraded", latency: "210 ms", checked: "A moment ago" },
  { name: "Documents", status: "Unknown", latency: "Not measured", checked: "Not checked" },
];

const sampleSecurityEvents = [
  {
    time: "02:08:42",
    severity: "High",
    action: "Failed sign-in attempt",
    actor: "user-104@example.test",
    resource: "Authentication",
  },
  {
    time: "02:06:13",
    severity: "Medium",
    action: "Access policy denied request",
    actor: "analyst-02@example.test",
    resource: "Case CASE-DEMO-018",
  },
  {
    time: "01:54:08",
    severity: "Low",
    action: "Role assignment changed",
    actor: "admin-01@example.test",
    resource: "Role ROLE-DEMO-03",
  },
];

function LocalAdminDemoPage() {
  const [activeDashboard, setActiveDashboard] = useState<"platform" | "soc" | "health">("platform");
  const isAllowed =
    import.meta.env.DEV &&
    (typeof window === "undefined" ||
      isLocalDashboardPreview(
        window.location.pathname,
        window.location.hostname,
        import.meta.env.DEV,
      ));

  if (!isAllowed) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-4">
        <p role="alert" className="rounded-xl border border-border bg-surface-solid p-6 text-sm">
          This preview is available only from a local development server.
        </p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              R
            </div>
            <div>
              <p className="text-sm font-semibold">Resolve</p>
              <p className="font-mono text-[10px] text-muted">LOCAL DASHBOARD PREVIEW</p>
            </div>
          </div>
          <span className="rounded-lg border border-border bg-surface-solid px-3 py-2 text-xs font-medium text-muted">
            Preview mode · read-only
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-[1480px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section role="status" className="rounded-xl border border-warn/30 bg-warn/5 p-4">
          <p className="text-sm font-semibold">Isolated local preview — synthetic data only</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            This page does not call Resolve services, read your database, or save changes. All names
            and numbers below are fictional examples.
          </p>
        </section>

        <nav aria-label="Preview dashboards" className="flex flex-wrap gap-2">
          {[
            { id: "platform", label: "Platform admin", icon: <Building2 className="size-4" /> },
            { id: "soc", label: "SOC operations", icon: <ShieldCheck className="size-4" /> },
            { id: "health", label: "Service health", icon: <Activity className="size-4" /> },
          ].map((dashboard) => (
            <button
              key={dashboard.id}
              type="button"
              aria-pressed={activeDashboard === dashboard.id}
              onClick={() => setActiveDashboard(dashboard.id as typeof activeDashboard)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                activeDashboard === dashboard.id
                  ? "border-primary/20 bg-primary/10 text-primary"
                  : "border-border bg-surface-solid text-muted hover:text-foreground"
              }`}
            >
              {dashboard.icon}
              {dashboard.label}
            </button>
          ))}
        </nav>

        <header>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
            {activeDashboard === "platform"
              ? "Platform administration"
              : activeDashboard === "soc"
                ? "Security operations"
                : "Service health"}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            {activeDashboard === "platform"
              ? "Platform overview"
              : activeDashboard === "soc"
                ? "Security overview"
                : "Service health overview"}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            {activeDashboard === "platform"
              ? "A local visual preview of cross-organization operations."
              : activeDashboard === "soc"
                ? "Fictional security events for layout and workflow preview."
                : "Fictional service states for layout and workflow preview."}
          </p>
        </header>

        {activeDashboard === "platform" ? (
          <>
            <section
              aria-label="Sample platform metrics"
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
            >
              <SampleMetric
                icon={<Building2 />}
                label="Organizations"
                value="41"
                detail="+6 this month"
              />
              <SampleMetric
                icon={<CircleCheck />}
                label="Active organizations"
                value="38"
                detail="92.7% active"
              />
              <SampleMetric
                icon={<Users />}
                label="Users"
                value="2,846"
                detail="Across sample organizations"
              />
              <SampleMetric
                icon={<Activity />}
                label="Open cases"
                value="826"
                detail="Sample records only"
              />
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
              <div className="rounded-xl border border-border bg-surface-solid p-4 sm:p-5">
                <div className="mb-4">
                  <h2 className="text-base font-semibold">Organization growth</h2>
                  <p className="mt-1 text-xs text-muted">Fictional monthly organization totals</p>
                </div>
                <div
                  className="h-[260px] min-w-0"
                  role="img"
                  aria-label="Sample organization growth chart"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={sampleGrowth}
                      margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
                    >
                      <CartesianGrid
                        stroke="var(--border)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        tick={{ fill: "var(--muted)", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: "var(--muted)", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 10,
                          borderColor: "var(--border)",
                          background: "var(--surface-solid)",
                        }}
                      />
                      <Bar
                        dataKey="organizations"
                        name="Organizations"
                        fill="var(--primary)"
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <section className="rounded-xl border border-border bg-surface-solid p-4 sm:p-5">
                <h2 className="text-base font-semibold">Recent activity</h2>
                <p className="mt-1 text-xs text-muted">Synthetic preview events</p>
                <ul className="mt-3 divide-y divide-border">
                  {sampleActivity.map((item) => (
                    <li key={item.action} className="flex gap-3 py-3">
                      <Clock3 className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{item.action}</p>
                        <p className="mt-1 text-xs text-muted">
                          {item.actor} · {item.time}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </section>

            <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
              <div className="border-b border-border px-4 py-4 sm:px-5">
                <h2 className="text-base font-semibold">Organizations</h2>
                <p className="mt-1 text-xs text-muted">Fictional records · actions disabled</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-background text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium sm:px-5">
                        Organization
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-medium">
                        Users
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-medium sm:px-5">
                        Cases
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sampleOrganizations.map((organization) => (
                      <tr key={organization.name}>
                        <th scope="row" className="px-4 py-3 font-medium sm:px-5">
                          {organization.name}
                        </th>
                        <td className="px-4 py-3">
                          <Tag tone={organization.status === "Active" ? "success" : "muted"}>
                            {organization.status}
                          </Tag>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{organization.users}</td>
                        <td className="px-4 py-3 text-right tabular-nums sm:px-5">
                          {organization.cases}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : activeDashboard === "soc" ? (
          <SocPreview />
        ) : (
          <HealthPreview />
        )}
      </div>
    </main>
  );
}

function SocPreview() {
  return (
    <div className="space-y-5">
      <section
        role="note"
        className="rounded-xl border border-border bg-surface-solid p-4 text-sm text-muted"
      >
        Sample events only. No audit service, authentication logs, or case data are queried.
      </section>
      <section
        aria-label="Synthetic security metrics"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <SampleMetric
          icon={<Activity />}
          label="Visible events"
          value="184"
          detail="Fictional 24-hour total"
        />
        <SampleMetric
          icon={<ShieldCheck />}
          label="Security alerts"
          value="7"
          detail="Synthetic examples"
        />
        <SampleMetric
          icon={<CircleCheck />}
          label="Failed sign-ins"
          value="12"
          detail="Not live authentication data"
        />
        <SampleMetric
          icon={<Users />}
          label="Access denials"
          value="5"
          detail="Synthetic examples"
        />
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-base font-semibold">Log explorer preview</h2>
          <p className="mt-1 text-xs text-muted">
            Fixture events · filtering and response actions disabled
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-background text-xs text-muted">
              <tr>
                {["Time", "Severity", "Action", "Actor", "Resource"].map((heading) => (
                  <th key={heading} scope="col" className="px-4 py-3 font-medium sm:px-5">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sampleSecurityEvents.map((event) => (
                <tr key={event.time}>
                  <td className="px-4 py-3 font-mono text-xs sm:px-5">{event.time}</td>
                  <td className="px-4 py-3">
                    <Tag
                      tone={
                        event.severity === "High"
                          ? "danger"
                          : event.severity === "Medium"
                            ? "warn"
                            : "muted"
                      }
                    >
                      {event.severity}
                    </Tag>
                  </td>
                  <td className="px-4 py-3 font-medium">{event.action}</td>
                  <td className="px-4 py-3 font-mono text-xs">{event.actor}</td>
                  <td className="px-4 py-3">{event.resource}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function HealthPreview() {
  return (
    <div className="space-y-5">
      <section
        role="note"
        className="rounded-xl border border-border bg-surface-solid p-4 text-sm text-muted"
      >
        Sample states only. No health probes are sent and these values do not reflect live service
        availability.
      </section>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SampleMetric
          icon={<Server />}
          label="Monitored services"
          value="5"
          detail="Fictional inventory"
        />
        <SampleMetric
          icon={<CircleCheck />}
          label="Operational"
          value="3"
          detail="Synthetic state"
        />
        <SampleMetric icon={<Activity />} label="Degraded" value="1" detail="Synthetic state" />
        <SampleMetric
          icon={<Clock3 />}
          label="Unknown"
          value="1"
          detail="Not checked in this preview"
        />
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-base font-semibold">Service readiness preview</h2>
          <p className="mt-1 text-xs text-muted">Fictional probe results · refresh disabled</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-background text-xs text-muted">
              <tr>
                {["Service", "State", "Probe time", "Last checked"].map((heading) => (
                  <th key={heading} scope="col" className="px-4 py-3 font-medium sm:px-5">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sampleServices.map((service) => (
                <tr key={service.name}>
                  <th scope="row" className="px-4 py-3 font-medium sm:px-5">
                    <span className="inline-flex items-center gap-2">
                      <Server className="size-4 text-primary" aria-hidden="true" />
                      {service.name}
                    </span>
                  </th>
                  <td className="px-4 py-3">
                    <Tag
                      tone={
                        service.status === "Operational"
                          ? "success"
                          : service.status === "Degraded"
                            ? "warn"
                            : "muted"
                      }
                    >
                      {service.status}
                    </Tag>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{service.latency}</td>
                  <td className="px-4 py-3 text-muted">{service.checked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function SampleMetric({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="rounded-xl border border-border bg-surface-solid p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className="text-primary" aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] text-muted">{detail}</p>
    </article>
  );
}
