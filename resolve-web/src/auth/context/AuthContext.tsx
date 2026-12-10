import { createContext, useContext, useMemo, type ReactNode } from "react";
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
import { useAuth } from "@/lib/auth-context";

const backendRoleNames: Record<string, RoleId> = {
  platformadministrator: "role-platform-admin",
  platformadmin: "role-platform-admin",
  organizationadministrator: "role-org-admin",
  orgadministrator: "role-org-admin",
  orgadmin: "role-org-admin",
  securityanalyst: "role-security-analyst",
  casemanager: "role-case-manager",
  workflowmanager: "role-workflow-manager",
  approvalmanager: "role-approval-manager",
  complianceanalyst: "role-compliance-analyst",
  auditor: "role-auditor",
  standarduser: "role-standard-user",
};

interface AuthContextValue {
  currentUser: User | null;
  authorization: AuthorizationContext;
  hasPermission: (permission: Permission) => boolean;
  hasRole: (roleId: RoleId) => boolean;
  canAccessCase: (caseId: string) => boolean;
  canAccessTask: (taskId: string) => boolean;
  canAccessWorkflow: (workflowId: string) => boolean;
  canAccessApproval: (approvalId: string) => boolean;
  canDecideApproval: (approvalId: string) => boolean;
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
  const { user: authenticatedUser } = useAuth();

  const value = useMemo<AuthContextValue>(() => {
    const currentUser = authenticatedUser
      ? {
          id: authenticatedUser.id,
          name: authenticatedUser.fullName || authenticatedUser.email,
          email: authenticatedUser.email,
          organizationId: authenticatedUser.organizationId,
          role: "Unassigned" as const,
          status: "active" as const,
          teamId: null,
        }
      : null;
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
    const assignedRoleNames = state.roles
      .filter((role) =>
        state.userRoleAssignments.some(
          (assignment) =>
            assignment.userId === authenticatedUser?.id && assignment.roleId === role.id,
        ),
      )
      .map((role) => backendRoleNames[role.name.toLowerCase().replace(/[^a-z]/g, "")])
      .filter((roleId): roleId is RoleId => Boolean(roleId));
    const roleIds = currentUser
      ? [...new Set([...service.getRoleIds(currentUser.id), ...assignedRoleNames])]
      : [];
    const authorization: AuthorizationContext = {
      user: currentUser,
      roleIds,
      permissionCodes: new Set(authenticatedUser?.permissions ?? []),
      authorizedCaseIds: new Set(state.cases.map((caseRecord) => caseRecord.id)),
    };

    return {
      currentUser,
      authorization,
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
      canDecideApproval: (approvalId) => {
        const item = state.approvals.find((approval) => approval.id === approvalId);
        return item ? service.canDecideApproval(authorization, item) : false;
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
  }, [state, authenticatedUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthorization() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuthorization must be used within AuthorizationProvider.");
  return value;
}
