import { useMemo, useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { useResolve } from "@/lib/resolve-store";
import { useAuthorization } from "@/auth/context/AuthContext";

export function DemoUserSwitcher({ compact = false }: { compact?: boolean }) {
  const { users, roles, userRoleAssignments } = useResolve();
  const { currentUser, switchUser } = useAuthorization();
  const [open, setOpen] = useState(false);

  const roleNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const assignment of userRoleAssignments) {
      const role = roles.find((item) => item.id === assignment.roleId);
      if (role) map.set(assignment.userId, role.name);
    }
    return map;
  }, [roles, userRoleAssignments]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={
          compact
            ? "flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-foreground/5 hover:text-foreground"
            : "flex max-w-[220px] items-center gap-2 rounded-lg border border-border bg-surface-solid px-2.5 py-1.5 text-sm"
        }
        aria-expanded={open}
      >
        <ShieldCheck className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 text-left">
          <span className="block truncate text-xs font-semibold">
            {currentUser?.name ?? "No demo user"}
          </span>
          {!compact && (
            <span className="block truncate font-mono text-[9px] text-muted">DEMO MODE</span>
          )}
        </span>
        <ChevronDown className="size-3 shrink-0 text-muted" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-[70] mt-2 w-72 rounded-xl border border-border bg-surface-solid p-1.5 shadow-xl rise">
          <div className="border-b border-border px-2 py-2">
            <p className="font-mono text-[9px] uppercase tracking-[0.15em] text-primary">
              DEMO MODE
            </p>
            <p className="mt-1 text-xs text-muted">Switch identity and effective permissions.</p>
          </div>
          <div className="max-h-80 overflow-y-auto py-1">
            {users
              .filter((user) => user.status === "active")
              .map((user) => (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => {
                    if (switchUser(user.id)) {
                      setOpen(false);
                    }
                  }}
                  className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-foreground/5 ${
                    currentUser?.id === user.id ? "bg-primary/5" : ""
                  }`}
                >
                  <span className="mt-0.5 size-2 shrink-0 rounded-full bg-primary" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{user.name}</span>
                    <span className="block truncate text-[11px] text-muted">{user.email}</span>
                    <span className="mt-1 block font-mono text-[9px] uppercase text-primary">
                      {roleNames.get(user.id) ?? "No role assigned"}
                    </span>
                  </span>
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
