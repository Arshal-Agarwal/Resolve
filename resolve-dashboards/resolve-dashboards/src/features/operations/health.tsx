import { useCallback, useState, useEffect } from "react";
import { Server, Activity } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/services/backendApi";
import {
  Heading,
  Refresh,
  Metric,
  Drawer,
  Facts,
  box,
  btn,
  field,
  grid,
  row,
  muted,
} from "./shared";
import { useFeed } from "./useFeed";
const colors = {
  operational: "bg-success",
  degraded: "bg-warn",
  unavailable: "bg-danger",
  unknown: "bg-muted",
};
const labels: Record<string, string> = {
  authentication: "Authentication",
  userTeam: "Users & teams",
  cases: "Case management",
  rbac: "Access control",
  documents: "Documents",
  workflows: "Workflows",
  notifications: "Notifications",
  organization: "Organization",
  audit: "Audit",
};
type Service = {
  name: string;
  status: keyof typeof colors;
  failureReason?: string;
  upstreamStatus?: number;
};
type Snapshot = { checkedAt: string; services: Service[] };
export default function Health() {
  const { accessToken } = useAuth();
  const [seconds, interval] = useState(30),
    [filter, choose] = useState(""),
    [q, search] = useState(""),
    [id, open] = useState(""),
    [table, list] = useState(false);
  const [history, record] = useState<Snapshot[]>([]);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await apiRequest<Snapshot>(
        "composition",
        "/api/v1/health/services",
        accessToken!,
        { signal },
      );
      if (
        !Number.isFinite(Date.parse(data.checkedAt)) ||
        !Array.isArray(data.services) ||
        !data.services.length
      )
        throw Error("Missing readiness data");
      return {
        ...data,
        services: data.services.map((s) => ({
          ...s,
          status: Object.hasOwn(colors, s.status) ? s.status : ("unknown" as const),
        })),
      };
    },
    [accessToken],
  );
  const { data, busy, error, refresh } = useFeed(load, seconds);
  useEffect(() => {
    if (data)
      record((prev) => [...prev.filter((s) => s.checkedAt !== data.checkedAt), data].slice(-24));
  }, [data]);
  const services = data?.services ?? [];
  const visible = services.filter(
    (s) =>
      (!filter || s.status === filter) &&
      [s.name, labels[s.name]].join(" ").toLowerCase().includes(q.toLowerCase()),
  );
  const item = services.find((s) => s.name === id);
  const good = services.filter((s) => s.status === "operational").length;
  return (
    <>
      <Heading title="Service health" hint="Downstream readiness · API Composition Service">
        <select
          aria-label="Refresh interval"
          className={field}
          value={seconds}
          onChange={(e) => interval(Number(e.target.value))}
        >
          {[0, 15, 30, 60, 120].map((n) => (
            <option key={n} value={n}>
              {n ? "Every " + n + "s" : "Manual only"}
            </option>
          ))}
        </select>
        <Refresh busy={busy} run={refresh} />
      </Heading>
      {error && (
        <p role="alert" className={box + " p-5"}>
          Monitoring unavailable. {error}
        </p>
      )}
      {busy && !data && <p role="status">Checking services…</p>}
      {data && (
        <>
          <div className={box + " flex items-center gap-4 p-5"}>
            <Activity className={good === services.length ? "text-success" : "text-warn"} />
            <div>
              <h2 className="font-semibold">
                {good === services.length
                  ? "All reported services ready"
                  : good + " of " + services.length + " services ready"}
              </h2>
              <p className={muted}>
                Snapshot from {new Date(data.checkedAt).toLocaleString()} · {history.length} checks
                this session
              </p>
            </div>
          </div>
          <div className={grid}>
            {Object.keys(colors).map((k) => (
              <Metric
                key={k}
                name={k[0]!.toUpperCase() + k.slice(1)}
                value={services.filter((s) => s.status === k).length}
                action={() => choose(k)}
              />
            ))}
          </div>
          <div className={row}>
            <input
              className={field + " flex-1"}
              aria-label="Find service"
              type="search"
              placeholder="Find a service"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select
              className={field}
              aria-label="Readiness"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">All states</option>
              {Object.keys(colors).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button className={btn} onClick={() => list(!table)}>
              {table ? "Grid view" : "List view"}
            </button>
          </div>
          <div className={table ? "space-y-2" : "grid gap-4 md:grid-cols-2 xl:grid-cols-3"}>
            {visible.map((s) => (
              <button
                key={s.name}
                onClick={() => open(s.name)}
                className={
                  box +
                  " w-full p-4 text-left hover:border-primary " +
                  (table ? row + " justify-between" : "space-y-4")
                }
              >
                <div className={row + " text-sm font-semibold"}>
                  <Server size={17} className="text-primary" />
                  {labels[s.name] ?? s.name}
                </div>
                <div className={row + " text-xs capitalize"}>
                  <span className={"size-2 rounded-full " + colors[s.status]} />
                  {s.status}
                </div>
                <div className={table ? "w-40" : "w-full"}>
                  <div className="flex gap-1">
                    {history.map((h) => {
                      const state = h.services.find((v) => v.name === s.name)?.status ?? "unknown";
                      return (
                        <span
                          key={h.checkedAt}
                          title={h.checkedAt + " · " + state}
                          className={"h-5 max-w-4 flex-1 rounded-sm " + colors[state]}
                        />
                      );
                    })}
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!visible.length && <p>No matching services.</p>}
          <p className={muted}>
            Bars show up to 24 checks since opening this page, newest on the right. Select a service
            for details.
          </p>
          {item && (
            <Drawer title={labels[item.name] ?? item.name} close={() => open("")}>
              <Facts
                items={{
                  Service: item.name,
                  State: item.status,
                  Checked: data.checkedAt,
                  "Failure reason": item.failureReason,
                  "HTTP status": item.upstreamStatus,
                }}
              />
              <h3 className="font-semibold">Session history</h3>
              {[...history].reverse().map((h) => (
                <p key={h.checkedAt} className={row + " justify-between text-xs"}>
                  {new Date(h.checkedAt).toLocaleTimeString()}
                  <span>{h.services.find((v) => v.name === id)?.status ?? "unknown"}</span>
                </p>
              ))}
            </Drawer>
          )}
        </>
      )}
    </>
  );
}
