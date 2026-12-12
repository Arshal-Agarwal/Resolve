import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useAuthorization } from "@/auth/context/AuthContext";
import { useResolve } from "@/lib/resolve-store";
import { useAuth } from "@/lib/auth-context";
import { Crumb, Shell } from "@/components/Shell";
import { Sheet, SheetTitle, SheetContent, SheetDescription } from "@/components/ui/sheet";
import { RefreshCw, ArrowRight, Building2, ShieldCheck, Activity } from "lucide-react";

export const btn =
  "inline-flex items-center justify-center gap-2 rounded-lg border bg-surface-solid px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-primary";
export const box = "rounded-xl border bg-surface-solid shadow-sm";
export const row = "flex flex-wrap items-center gap-2";
export const field =
  "min-w-0 max-w-full rounded-lg border bg-surface-solid px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-primary";
export const grid = "grid grid-cols-2 gap-3 lg:grid-cols-4";
export const muted = "text-xs text-muted";
const pages = {
  admin: { title: "Platform administration", icon: Building2 },
  soc: { title: "Security operations", icon: ShieldCheck },
  health: { title: "Service health", icon: Activity },
};
export type Area = keyof typeof pages;
function useAreas() {
  const { hasRole, hasPermission } = useAuthorization();
  const admin = hasRole("role-platform-admin");
  return {
    admin: admin && hasPermission("dashboard.view"),
    soc: (admin || hasRole("role-security-analyst")) && hasPermission("audit.view"),
    health: admin && hasPermission("dashboard.view"),
  };
}
export function Workspace({ area, children }: { area: Area; children: ReactNode }) {
  const allowed = useAreas();
  const { ready, selectedOrganizationId } = useResolve();
  const { user, accessToken } = useAuth();
  if (!ready)
    return (
      <p role="status" className="p-8">
        Loading workspace…
      </p>
    );
  const title = pages[area].title;
  return (
    <Shell breadcrumb={<Crumb parts={["Operations", title]} />}>
      <div className="mx-auto max-w-[1480px] space-y-5 p-4 pb-24 sm:p-7">
        {allowed[area] && user && accessToken ? (
          <div
            key={JSON.stringify([user.id, user.organizationId, selectedOrganizationId])}
            className="space-y-5"
          >
            <nav aria-label="Operations dashboards" className={row}>
              {(Object.keys(pages) as Area[])
                .filter((k) => allowed[k])
                .map((k) => {
                  const Icon = pages[k].icon;
                  return (
                    <Link
                      key={k}
                      to={("/" + k) as "/admin" | "/soc" | "/health"}
                      aria-current={area === k ? "page" : undefined}
                      className={
                        area === k
                          ? "inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
                          : btn
                      }
                    >
                      <Icon size={15} />
                      {pages[k].title}
                    </Link>
                  );
                })}
            </nav>
            {children}
          </div>
        ) : (
          <div role="alert" className={box + " p-6"}>
            Access restricted.{" "}
            <Link className="text-primary" to="/app">
              Return to dashboard
            </Link>
          </div>
        )}
      </div>
    </Shell>
  );
}
export function Heading({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <div className={row + " justify-between"}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted">{hint}</p>
      </div>
      <div className={row}>{children}</div>
    </div>
  );
}
export function Refresh({ busy, run }: { busy: boolean; run: () => void }) {
  return (
    <button className={btn} disabled={busy} onClick={run}>
      <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
      {busy ? "Updating" : "Refresh"}
    </button>
  );
}
export function Metric({
  name,
  value,
  action,
}: {
  name: string;
  value: ReactNode;
  action?: () => void;
}) {
  const content = (
    <>
      <div className={row + " justify-between text-xs font-medium text-muted"}>
        {name}
        {action && <ArrowRight size={14} />}
      </div>
      <div className="mt-2 break-words text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </div>
    </>
  );
  return action ? (
    <button onClick={action} className={box + " p-4 text-left hover:border-primary"}>
      {content}
    </button>
  ) : (
    <div className={box + " p-4"}>{content}</div>
  );
}
export function Drawer({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <SheetContent className="overflow-auto break-words bg-popover p-6">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>Resolve · Operations</SheetDescription>
        <div className="mt-5 space-y-4 text-sm">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
export function Facts({ items }: { items: Record<string, ReactNode> }) {
  return (
    <dl className="divide-y">
      {Object.entries(items).map(([k, v]) => (
        <div key={k} className="py-3">
          <dt className={muted}>{k}</dt>
          <dd className="mt-1 break-all font-mono text-xs">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Pager({
  page,
  count,
  set,
}: {
  page: number;
  count: number;
  set: (n: number) => void;
}) {
  return (
    <div className={row + " justify-end p-3"}>
      <span className={muted}>
        Page {page + 1} of {Math.max(count, 1)}
      </span>
      <button className={btn} disabled={!page} onClick={() => set(page - 1)}>
        Previous
      </button>
      <button className={btn} disabled={page + 1 >= count} onClick={() => set(page + 1)}>
        Next
      </button>
    </div>
  );
}
