import { useCallback, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth-context";
import { useAuthorization } from "@/auth/context/AuthContext";
import { searchAudit } from "@/services/auditApi";
import { Heading, Refresh, Drawer, Facts, Pager, box, btn, field, muted, row } from "./shared";
import { useFeed } from "./useFeed";

const initial = { search: "", actorId: "", resourceType: "", hours: "24", ascending: false };
export default function Soc() {
  const { accessToken } = useAuth();
  const { canAccessCase, hasRole } = useAuthorization();
  const [draft, edit] = useState(initial),
    [filters, apply] = useState(initial),
    [page, set] = useState(0),
    [live, toggle] = useState(false),
    [id, open] = useState("");
  function submit(v: typeof initial) {
    set(0);
    edit(v);
    apply(v);
    open("");
  }
  const load = useCallback(
    async (signal: AbortSignal) => {
      const { search, actorId, resourceType, hours, ascending } = filters;
      const response = await searchAudit(
        {
          page,
          size: 25,
          sort: ascending ? "timestamp,asc" : "timestamp,desc",
          ...(hours ? { from: new Date(Date.now() - Number(hours) * 3600000).toISOString() } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(actorId.trim() ? { actorId: actorId.trim() } : {}),
          ...(resourceType.trim() ? { resourceType: resourceType.trim().toUpperCase() } : {}),
        },
        accessToken!,
        signal,
      );
      return {
        events: response.content.map(({ details: _, ...event }) => event),
        pages: response.totalPages,
        checked: new Date().toLocaleTimeString(),
      };
    },
    [accessToken, page, filters],
  );
  const feed = useFeed(load, live && !page ? 15 : 0, Boolean(id));
  const events =
    feed.data?.events.filter((e) =>
      e.caseId ? canAccessCase(e.caseId) : hasRole("role-platform-admin"),
    ) ?? [];
  const item = events.find((e) => e.id === id);
  const counts = new Map<string, number>();
  for (const event of events)
    counts.set(event.resourceType, (counts.get(event.resourceType) ?? 0) + 1);
  return (
    <>
      <Heading title="Security operations" hint="Audit log · Events within your access scope">
        <label className={btn}>
          <input type="checkbox" checked={live} onChange={(e) => toggle(e.target.checked)} />
          Auto · 15s
        </label>
        <Refresh busy={feed.busy} run={feed.refresh} />
      </Heading>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit({ ...draft });
        }}
        className={box + " grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5"}
      >
        {(["search", "actorId", "resourceType"] as const).map((k, i) => (
          <label className={muted + " grid gap-2"} key={k}>
            {["Search", "Actor ID", "Resource type"][i]}
            <input
              className={field + " text-foreground"}
              type="search"
              placeholder={["Search audit events", "Any actor", "e.g. CASE"][i]}
              value={draft[k]}
              onChange={(e) => edit({ ...draft, [k]: e.target.value })}
            />
          </label>
        ))}
        <label className={muted + " grid gap-2"}>
          Time range
          <select
            className={field + " text-foreground"}
            value={draft.hours}
            onChange={(e) => edit({ ...draft, hours: e.target.value })}
          >
            {[
              ["0.25", "Last 15 minutes"],
              ["1", "Last hour"],
              ["6", "Last 6 hours"],
              ["24", "Last 24 hours"],
              ["168", "Last 7 days"],
              ["", "All available"],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <div className={row + " self-end"}>
          <button className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            Apply
          </button>
          <button className={btn} type="button" onClick={() => submit(initial)}>
            Reset
          </button>
        </div>
      </form>
      {feed.error && (
        <p role="alert" className={box + " p-5"}>
          {feed.error}
        </p>
      )}
      {feed.busy && !feed.data && <p role="status">Loading events…</p>}
      {feed.data && (
        <section className={box}>
          <header className={row + " justify-between border-b p-4"}>
            <h2 className="font-semibold">Log explorer</h2>
            <span className={muted}>
              {events.length} visible on this page · Updated {feed.data.checked}
              {live && (page || id) ? " · Auto-refresh paused" : ""}
            </span>
          </header>
          {counts.size > 0 && (
            <div className={row + " p-4"}>
              {[...counts].map(([key, n]) => (
                <button
                  key={key}
                  className={btn}
                  onClick={() => submit({ ...filters, resourceType: key })}
                >
                  {key} <span className="text-primary">{n}</span>
                </button>
              ))}
            </div>
          )}
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full whitespace-nowrap text-left text-xs">
              <thead className="sticky top-0 bg-popover text-muted">
                <tr>
                  <th className="p-4">
                    <button onClick={() => submit({ ...filters, ascending: !filters.ascending })}>
                      Time (UTC) {filters.ascending ? "↑" : "↓"}
                    </button>
                  </th>
                  {["Action", "Resource", "Actor ID", "Case ID"].map((s) => (
                    <th className="p-4" key={s}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr
                    key={e.id}
                    className="cursor-pointer border-t hover:bg-primary/5"
                    onClick={() => open(e.id)}
                  >
                    <td className="p-4 font-mono">
                      {new Date(e.timestamp).toISOString().slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="p-4">
                      <button className="font-semibold text-primary" onClick={() => open(e.id)}>
                        {e.action}
                      </button>
                    </td>
                    <td className="p-4">{e.resourceType}</td>
                    <td className="max-w-48 truncate p-4 font-mono">{e.actorId ?? "—"}</td>
                    <td className="max-w-48 truncate p-4 font-mono">{e.caseId ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!events.length && (
            <p className="p-6 text-sm text-muted">
              No visible events on this page. Try another page or time range.
            </p>
          )}
          <Pager page={page} count={feed.data.pages} set={set} />
        </section>
      )}
      {item && (
        <Drawer title={item.action} close={() => open("")}>
          <Facts
            items={{
              Event: item.id,
              Timestamp: item.timestamp,
              Actor: item.actorId,
              Resource: item.resourceType,
              "Resource ID": item.resourceId,
              Case: item.caseId,
            }}
          />
          <div className={row}>
            {item.actorId && (
              <button
                className={btn}
                onClick={() => submit({ ...filters, actorId: item.actorId! })}
              >
                Filter by actor
              </button>
            )}
            {item.caseId && (
              <Link className={btn} to="/cases/$id" params={{ id: item.caseId }}>
                Open case →
              </Link>
            )}
          </div>
        </Drawer>
      )}
    </>
  );
}
