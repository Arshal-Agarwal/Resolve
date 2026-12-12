import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useResolve } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";
import {
  Heading,
  Refresh,
  Metric,
  Drawer,
  Facts,
  Pager,
  box,
  btn,
  field,
  grid,
  row,
  muted,
} from "./shared";

const paths = {
  Organizations: "/organization",
  Users: "/users",
  Teams: "/teams",
  Roles: "/rbac/roles",
} as const;
type Tab = keyof typeof paths;
type Entry = {
  id: string;
  name: string;
  status: string;
  info: string;
  details: Record<string, string>;
};
export default function Admin() {
  const {
    organizations,
    users,
    teams,
    roles,
    cases,
    approvals,
    reload,
    loadErrors,
    selectedOrganizationId,
  } = useResolve();
  const { hasPermission: can, canAccessCase } = useAuthorization();
  const [tab, choose] = useState<Tab>("Organizations"),
    [query, search] = useState(""),
    [page, set] = useState(0),
    [status, filter] = useState(""),
    [selected, open] = useState(""),
    [busy, loading] = useState(false),
    [failed, fail] = useState(false);
  const groups: Record<Tab, Entry[]> = {
    Organizations: can("organizations.view")
      ? organizations.map((o) => ({
          ...o,
          info: o.slug,
          details: { Created: o.createdAt, Slug: o.slug },
        }))
      : [],
    Users: can("users.view")
      ? users.map((u) => ({
          ...u,
          info: u.email,
          details: {
            Role: u.role,
            Team: teams.find((t) => t.id === u.teamId)?.name ?? "—",
            Organization: organizations.find((o) => o.id === u.organizationId)?.name ?? "—",
          },
        }))
      : [],
    Teams: can("users.view")
      ? teams.map((t) => ({
          ...t,
          info: t.description,
          status: t.memberIds ? t.memberIds.length + " members" : "—",
          details: { Description: t.description },
        }))
      : [],
    Roles: can("roles.view")
      ? roles.map((r) => ({
          ...r,
          info: r.description,
          status: r.isSystemRole ? "System" : "Custom",
          details: { Permissions: r.permissionIds.join(", ") || "—" },
        }))
      : [],
  };
  const allowed = {
    Organizations: can("organizations.view"),
    Users: can("users.view"),
    Teams: can("users.view"),
    Roles: can("roles.view"),
  };
  const list = groups[tab]
    .filter(
      (e) =>
        (!status || e.status === status) &&
        [e.name, e.info, e.id].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const item = list.find((e) => e.id === selected);
  const visible = cases.filter((c) => canAccessCase(c.id));
  const pages = Math.ceil(list.length / 10),
    current = Math.min(page, Math.max(0, pages - 1));
  function switchTo(t: Tab) {
    choose(t);
    search("");
    filter("");
    set(0);
    open("");
  }
  return (
    <>
      <Heading
        title="Platform administration"
        hint={
          "Loaded records · " +
          (organizations.find((o) => o.id === selectedOrganizationId)?.name ??
            "Current access scope")
        }
      >
        <Refresh
          busy={busy}
          run={async () => {
            loading(true);
            fail(false);
            try {
              await reload();
            } catch {
              fail(true);
            } finally {
              loading(false);
            }
          }}
        />
      </Heading>
      {(failed || loadErrors.length > 0) && (
        <p role="alert">Some records could not be loaded. Counts may be incomplete.</p>
      )}
      <div className={grid}>
        {(Object.keys(paths) as Tab[])
          .filter((t) => allowed[t])
          .map((t) => (
            <Metric key={t} name={t} value={groups[t].length} action={() => switchTo(t)} />
          ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={box + " p-5 lg:col-span-2"}>
          <div className={row + " justify-between"}>
            <h2 className="font-semibold">Case workload</h2>
            <Link className="text-xs text-primary" to="/cases">
              View cases →
            </Link>
          </div>
          <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-secondary">
            {["open", "in_review", "blocked", "resolved"].map((s, i) => (
              <div
                key={s}
                className={["bg-primary", "bg-warn", "bg-danger", "bg-success"][i]}
                style={{
                  width:
                    (100 * visible.filter((c) => c.status === s).length) / (visible.length || 1) +
                    "%",
                }}
              />
            ))}
          </div>
          <div className={row + " mt-4 justify-between"}>
            {["Open", "In review", "Blocked", "Resolved"].map((s, i) => (
              <div key={s} className={row + " text-xs"}>
                <span
                  className={
                    "size-2 rounded-full " + ["bg-primary", "bg-warn", "bg-danger", "bg-success"][i]
                  }
                />
                {s}{" "}
                <strong>
                  {visible.filter((c) => c.status === s.toLowerCase().replace(" ", "_")).length}
                </strong>
              </div>
            ))}
          </div>
        </section>
        <section className={box + " space-y-3 p-5 text-sm"}>
          <h2 className="font-semibold">Review queue</h2>
          {can("approvals.view") && (
            <Link className={row + " justify-between hover:text-primary"} to="/approvals">
              Pending approvals <b>{approvals.filter((a) => a.status === "pending").length}</b>
            </Link>
          )}
          <button
            className={row + " w-full justify-between hover:text-primary"}
            onClick={() => {
              switchTo("Users");
              filter("disabled");
            }}
          >
            Disabled accounts <b>{users.filter((u) => u.status === "disabled").length}</b>
          </button>
        </section>
      </div>
      <section className={box}>
        <div className={row + " border-b p-4"}>
          {(Object.keys(paths) as Tab[])
            .filter((t) => allowed[t])
            .map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                className={
                  tab === t
                    ? "rounded-lg bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"
                    : btn
                }
                onClick={() => switchTo(t)}
              >
                {t}
              </button>
            ))}
        </div>
        <div className={row + " p-4"}>
          <input
            className={field + " flex-1"}
            type="search"
            aria-label="Search directory"
            placeholder={"Search " + tab.toLowerCase()}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              set(0);
            }}
          />
          <select
            className={field}
            aria-label="Filter directory"
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              set(0);
            }}
          >
            <option value="">All {tab.toLowerCase()}</option>
            {Array.from(new Set([...groups[tab].map((e) => e.status), status]))
              .filter(Boolean)
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
          {allowed[tab] && (
            <Link to={paths[tab]} className={btn + " text-primary"}>
              Manage {tab.toLowerCase()} →
            </Link>
          )}
        </div>
        {list.slice(current * 10, current * 10 + 10).map((e) => (
          <button
            className="flex w-full items-center gap-3 border-t px-5 py-3 text-left hover:bg-secondary"
            key={e.id}
            onClick={() => open(e.id)}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-semibold text-primary">
              {e.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{e.name}</span>
              <span className={muted + " block truncate"}>{e.info}</span>
            </span>
            <span className="rounded-full bg-secondary px-2 py-1 text-xs">{e.status}</span>
          </button>
        ))}
        {!list.length && (
          <p className="p-6 text-sm text-muted">No matching records in this scope.</p>
        )}
        <Pager page={current} count={pages} set={set} />
      </section>
      {item && (
        <Drawer title={item.name} close={() => open("")}>
          <Facts items={{ ID: item.id, Status: item.status, ...item.details }} />
          <Link className={btn} to={paths[tab]}>
            Manage {tab.toLowerCase()} →
          </Link>
        </Drawer>
      )}
    </>
  );
}
