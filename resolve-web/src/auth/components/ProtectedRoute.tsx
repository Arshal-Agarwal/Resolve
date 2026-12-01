import type { ReactNode } from "react";
import { useAuthorization } from "@/auth/context/AuthContext";
import type { Permission } from "@/auth/types/auth.types";
import { AccessDenied } from "@/auth/components/AccessDenied";

export function ProtectedRoute({
  permission,
  children,
  organizationId,
}: {
  permission: Permission;
  children: ReactNode;
  organizationId?: string;
}) {
  const { hasPermission, canPerformAction } = useAuthorization();
  if (!hasPermission(permission) || !canPerformAction(permission, organizationId)) {
    return <AccessDenied />;
  }
  return <>{children}</>;
}
