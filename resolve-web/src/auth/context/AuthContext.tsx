import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  useResolve,
  type ApprovalRequest,
  type CaseRecord,
  type DocumentRecord,
  type TaskRecord,
  type User,
  type Workflow,
} from "@/lib/resolve-store";
import {
  AuthorizationService,
  type AuthorizationContext,
} from "@/auth/services/authorizationService";
import type { AuthorizationSnapshot } from "@/auth/policies/accessPolicies";
import type { Permission, RoleId } from "@/auth/types/auth.types";

export const DEMO_CURRENT_USER_KEY = "resolve-rbac-current-user";

interface AuthContextValue {
  currentUser: User | null;
  authorization: AuthorizationContext;
  switchUser: (userId: string) => boolean;
  hasPermission: (permission: Permission) => boolean;
  hasRole: (roleId: RoleId) => boolean;
  canAccessCase: (caseId: string) => boolean;
  canAccessTask: (taskId: string) => boolean;
  canAccessWorkflow: (workflowId: string) => boolean;
  canAccessApproval: (approvalId: string) => boolean;
  canAccessDocument: (documentId: string) => boolean;
  canAccessFile: (fileId: string) => boolean;
  canPerformAction: (permission: Permission, organizationId?: string) => boolean;
  canViewRecord: (
    record: CaseRecord | TaskRecord | Workflow | ApprovalRequest | DocumentRecord,
  ) => boolean;
  canEditRecord: (record: CaseRecord | TaskRecord | Workflow | ApprovalRequest) => boolean;
  getAccessibleRecords: <
    T extends CaseRecord | TaskRecord | Workflow | ApprovalRequest | DocumentRecord,
  >(
    records: readonly T[],
  ) => T[];
  service: AuthorizationService;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthorizationProvider({ children }: { children: ReactNode }) {
  const state = useResolve();
  const { ready } = state;
  const [currentUserId, setCurrentUserId] = useState(() =>
    typeof window === "undefined"
      ? "u-ananya"
      : (window.sessionStorage.getItem(DEMO_CURRENT_USER_KEY) ?? "u-ananya"),
  );

  useEffect(() => {
    if (!ready) return;
    if (!state.users.some((user) => user.id === currentUserId && user.status === "active")) {
      setCurrentUserId("u-ananya");
      window.sessionStorage.setItem(DEMO_CURRENT_USER_KEY, "u-ananya");
    }
  }, [ready, state.users, currentUserId]);

  const value = useMemo<AuthContextValue>(() => {
    const currentUser =
      state.users.find((user) => user.id === currentUserId && user.status === "active") ?? null;
    const snapshot: AuthorizationSnapshot = {
      users: state.users,
      roles: state.roles,
      userRoleAssignments: state.userRoleAssignments,
      cases: state.cases,
      tasks: state.tasks,
      workflows: state.workflows,
      approvals: state.approvals,
      documents: state.documents,
      attachmentRelationships: state.attachmentRelationships,
    };
    const service = new AuthorizationService(snapshot);
    const roleIds = currentUser ? service.getRoleIds(currentUser.id) : [];
    const authorization: AuthorizationContext = { user: currentUser, roleIds };

    return {
      currentUser,
      authorization,
      switchUser: (userId: string) => {
        const user = state.users.find((item) => item.id === userId && item.status === "active");
        if (!user) return false;
        setCurrentUserId(userId);
        window.sessionStorage.setItem(DEMO_CURRENT_USER_KEY, userId);
        return true;
      },
      hasPermission: (permission) => service.hasPermission(authorization, permission),
      hasRole: (roleId) => service.hasRole(authorization, roleId),
      canAccessCase: (caseId) => {
        const item = state.cases.find((caseRecord) => caseRecord.id === caseId);
        return item ? service.canAccessCase(authorization, item) : false;
      },
      canAccessTask: (taskId) => {
        const item = state.tasks.find((task) => task.id === taskId);
        return item ? service.canAccessTask(authorization, item) : false;
      },
      canAccessWorkflow: (workflowId) => {
        const item = state.workflows.find((workflow) => workflow.id === workflowId);
        return item ? service.canAccessWorkflow(authorization, item) : false;
      },
      canAccessApproval: (approvalId) => {
        const item = state.approvals.find((approval) => approval.id === approvalId);
        return item ? service.canAccessApproval(authorization, item) : false;
      },
      canAccessDocument: (documentId) => {
        const item = state.documents.find((document) => document.id === documentId);
        return item ? service.canAccessDocument(authorization, item) : false;
      },
      canAccessFile: (fileId) => service.canAccessFile(authorization, fileId),
      canViewRecord: (record) => service.canViewRecord(authorization, record),
      canEditRecord: (record) => service.canEditRecord(authorization, record),
      getAccessibleRecords: (records) => service.getAccessibleRecords(authorization, records),
      canPerformAction: (permission, organizationId) =>
        service.canPerformAction(
          authorization,
          permission,
          organizationId ? { organizationId } : undefined,
        ),
      service,
    };
  }, [state, currentUserId]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthorization() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuthorization must be used within AuthorizationProvider.");
  return value;
}
