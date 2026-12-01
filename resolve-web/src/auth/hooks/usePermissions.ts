import { useAuthorization } from "@/auth/context/AuthContext";

export function usePermissions() {
  const { hasPermission, hasRole, canPerformAction } = useAuthorization();
  return { hasPermission, hasRole, canPerformAction };
}
