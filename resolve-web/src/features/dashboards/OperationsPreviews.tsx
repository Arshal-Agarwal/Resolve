import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Activity, CircleAlert, Clock3, Server, ShieldCheck, Users } from "lucide-react";
import { Tag } from "@/components/bits";

const securityEvents = [
  {
    id: "EVT-DEMO-9821",
    timestamp: "2026-12-12 02:08:42 UTC",
    severity: "High",
    action: "Failed sign-in attempt",
    actor: "user-104@example.test",
    resource: "Authentication",
    category: "Authentication",
    outcome: "Denied",
    correlation: "corr-demo-a71c",
  },
  {
    id: "EVT-DEMO-9818",
    timestamp: "2026-12-12 02:06:13 UTC",
    severity: "Medium",
    action: "Access policy denied request",
    actor: "analyst-02@example.test",
    resource: "CASE-DEMO-018",
    category: "Authorization",
    outcome: "Denied",
    correlation: "corr-demo-0f42",
  },
  {
    id: "EVT-DEMO-9804",
    timestamp: "2026-12-12 01:54:08 UTC",
    severity: "Low",
    action: "Role assignment changed",
    actor: "admin-01@example.test",
    resource: "ROLE-DEMO-03",
    category: "Identity",
    outcome: "Success",
    correlation: "corr-demo-b50e",
  },
  {
    id: "EVT-DEMO-9792",
    timestamp: "2026-12-12 01:41:26 UTC",
    severity: "Medium",
    action: "Repeated authentication failures",
    actor: "user-218@example.test",
    resource: "Authentication",
    category: "Authentication",
    outcome: "Flagged",
    correlation: "corr-demo-d813",
  },
  {
    id: "EVT-DEMO-9777",
    timestamp: "2026-12-12 01:22:05 UTC",
    severity: "Low",
    action: "User profile updated",
    actor: "admin-01@example.test",
    resource: "USER-DEMO-77",
    category: "Identity",
    outcome: "Success",
    correlation: "corr-demo-6150",
  },
];

const services = [
  {
    name: "Authentication Service",
    id: "authentication",
    status: "Operational",
    latency: "42 ms",
    checked: "02:08:55 UTC",
    dependencies: "PostgreSQL · Redis",
    history: ["Operational", "Operational", "Operational", "Operational"],
  },
  {
    name: "RBAC Service",
    id: "rbac",
    status: "Operational",
    latency: "38 ms",
    checked: "02:08:54 UTC",
    dependencies: "PostgreSQL",
    history: ["Operational", "Operational", "Operational", "Operational"],
  },
  {
    name: "Organization Service",
    id: "organization",
    status: "Operational",
    latency: "51 ms",
    checked: "02:08:54 UTC",
    dependencies: "PostgreSQL",
    history: ["Operational", "Operational", "Operational", "Operational"],
  },
  {
    name: "Audit Service",
    id: "audit",
    status: "Degraded",
    latency: "210 ms",
    checked: "02:08:53 UTC",
    dependencies: "PostgreSQL · Kafka",
    history: ["Operational", "Degraded", "Degraded", "Degraded"],
  },
  {
    name: "Document Service",
    id: "documents",
    status: "Unknown",
    latency: "Not measured",
    checked: "Not checked",
    dependencies: "Object storage · ClamAV",
    history: ["Unknown", "Unknown", "Unknown", "Unknown"],
  },
];

function PreviewMetric({
  label,
  value,
  description,
  icon,
}: {
  label: string;
  value: string;
  description: string;
  icon: ReactNode;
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
      <p className="mt-1 text-[11px] text-muted">{description}</p>
    </article>
  );
}

function severityTone(severity: string): "danger" | "warn" | "muted" {
  if (severity === "High" || severity === "Critical") return "danger";
  if (severity === "Medium") return "warn";
  return "muted";
}

export function SocPreview() {
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const visibleEvents = useMemo(
    () =>
      securityEvents.filter((event) => {
        const matchesQuery = Object.values(event)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase());
        return matchesQuery && (!severity || event.severity === severity);
      }),
    [query, severity],
  );
  const selectedEvent = securityEvents.find((event) => event.id === selectedId);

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
        <PreviewMetric
          icon={<Activity />}
          label="Visible events"
          value="184"
          description="Fictional 24-hour total"
        />
        <PreviewMetric
          icon={<ShieldCheck />}
          label="Security alerts"
          value="7"
          description="Synthetic examples"
        />
        <PreviewMetric
          icon={<CircleAlert />}
          label="Failed sign-ins"
          value="12"
          description="Not live authentication data"
        />
        <PreviewMetric
          icon={<Users />}
          label="Access denials"
          value="5"
          description="Synthetic examples"
        />
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-surface-solid">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <h2 className="text-base font-semibold">Security event explorer</h2>
          <p className="mt-1 text-xs text-muted">
            Fixture events · case links and response actions are disabled
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="demo-event-search">
              Search sample events
            </label>
            <input
              id="demo-event-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search action, actor, resource, or event ID"
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <label className="sr-only" htmlFor="demo-event-severity">
              Filter by sample severity
            </label>
            <select
              id="demo-event-severity"
              value={severity}
              onChange={(event) => setSeverity(event.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">All severities</option>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-background text-xs text-muted">
              <tr>
                {["Timestamp", "Severity", "Action", "Actor", "Resource", "Outcome"].map(
                  (heading) => (
                    <th key={heading} scope="col" className="px-4 py-3 font-medium sm:px-5">
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleEvents.map((event) => (
                <tr key={event.id} className="hover:bg-primary/5">
                  <td className="px-4 py-3 font-mono text-xs sm:px-5">{event.timestamp}</td>
                  <td className="px-4 py-3">
                    <Tag tone={severityTone(event.severity)}>{event.severity}</Tag>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setSelectedId(event.id)}
                      className="text-left font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {event.action}
                    </button>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{event.actor}</td>
                  <td className="px-4 py-3 font-mono text-xs">{event.resource}</td>
                  <td className="px-4 py-3">{event.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visibleEvents.length && (
          <p className="p-6 text-center text-sm text-muted">
            No sample events match these filters.
          </p>
        )}
      </section>
      {selectedEvent && (
        <section
          aria-label="Sample event details"
          className="rounded-xl border border-primary/20 bg-surface-solid p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">{selectedEvent.action}</h2>
              <p className="mt-1 font-mono text-xs text-muted">{selectedEvent.id}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-foreground/5"
            >
              Close details
            </button>
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-muted">Category</dt>
              <dd className="mt-1">{selectedEvent.category}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Outcome</dt>
              <dd className="mt-1">{selectedEvent.outcome}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Correlation ID</dt>
              <dd className="mt-1 font-mono text-xs">{selectedEvent.correlation}</dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}

function healthTone(status: string): "success" | "warn" | "danger" | "muted" {
  if (status === "Operational") return "success";
  if (status === "Degraded") return "warn";
  if (status === "Unavailable") return "danger";
  return "muted";
}

export function HealthPreview() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const filteredServices = services.filter(
    (service) =>
      (!status || service.status === status) &&
      `${service.name} ${service.id} ${service.dependencies}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const selectedService = services.find((service) => service.id === selectedId);
  const operationalCount = services.filter((service) => service.status === "Operational").length;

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
        <PreviewMetric
          icon={<Server />}
          label="Monitored services"
          value={String(services.length)}
          description="Fictional inventory"
        />
        <PreviewMetric
          icon={<Activity />}
          label="Operational"
          value={String(operationalCount)}
          description="Synthetic state"
        />
        <PreviewMetric
          icon={<CircleAlert />}
          label="Degraded"
          value={String(services.filter((service) => service.status === "Degraded").length)}
          description="Synthetic state"
        />
        <PreviewMetric
          icon={<Clock3 />}
          label="Unknown"
          value={String(services.filter((service) => service.status === "Unknown").length)}
          description="Not checked in this preview"
        />
      </section>
      <section className="rounded-xl border border-border bg-surface-solid">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
          <div>
            <h2 className="text-base font-semibold">Service readiness</h2>
            <p className="mt-1 text-xs text-muted">Fictional probe results · refresh disabled</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="demo-service-search">
              Search sample services
            </label>
            <input
              id="demo-service-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find service or dependency"
              className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <label className="sr-only" htmlFor="demo-service-status">
              Filter sample service status
            </label>
            <select
              id="demo-service-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">All states</option>
              {["Operational", "Degraded", "Unavailable", "Unknown"].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
        </div>
        <ul className="divide-y divide-border">
          {filteredServices.map((service) => (
            <li key={service.id}>
              <button
                type="button"
                onClick={() => setSelectedId(selectedId === service.id ? null : service.id)}
                aria-expanded={selectedId === service.id}
                className="grid w-full gap-3 px-4 py-4 text-left transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:grid-cols-[minmax(180px,1.3fr)_120px_120px_minmax(180px,1fr)] sm:items-center sm:px-5"
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <Server className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  {service.name}
                </span>
                <span>
                  <Tag tone={healthTone(service.status)}>{service.status}</Tag>
                </span>
                <span className="font-mono text-xs">{service.latency}</span>
                <span className="text-xs text-muted">Checked {service.checked}</span>
              </button>
            </li>
          ))}
        </ul>
        {!filteredServices.length && (
          <p className="p-6 text-center text-sm text-muted">
            No sample services match these filters.
          </p>
        )}
      </section>
      {selectedService && (
        <section
          aria-label="Sample service details"
          className="rounded-xl border border-primary/20 bg-surface-solid p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">{selectedService.name}</h2>
              <p className="mt-1 font-mono text-xs text-muted">{selectedService.id}</p>
            </div>
            <Tag tone={healthTone(selectedService.status)}>{selectedService.status}</Tag>
          </div>
          <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
            <p>
              <span className="block text-xs text-muted">Readiness probe</span>
              <span className="mt-1 block">Synthetic example result</span>
            </p>
            <p>
              <span className="block text-xs text-muted">Dependencies</span>
              <span className="mt-1 block">{selectedService.dependencies}</span>
            </p>
            <p>
              <span className="block text-xs text-muted">Recent sample checks</span>
              <span className="mt-1 flex gap-1" aria-label="Sample probe history">
                {selectedService.history.map((item, index) => (
                  <span
                    key={`${item}-${index}`}
                    className={`h-3 flex-1 rounded-sm ${
                      item === "Operational"
                        ? "bg-success"
                        : item === "Degraded"
                          ? "bg-warn"
                          : "bg-foreground/20"
                    }`}
                  />
                ))}
              </span>
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
