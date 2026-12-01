import type { ReactNode } from "react";
import { usePermissions } from "@/auth/hooks/usePermissions";
import type { Permission } from "@/auth/types/auth.types";

export function PermissionGate({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { hasPermission } = usePermissions();
  return hasPermission(permission) ? <>{children}</> : <>{fallback}</>;
}
