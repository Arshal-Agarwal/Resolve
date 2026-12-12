import { getRoleDefinition, ROLE_CATALOG } from "@/auth/config/roles.config";
import type { Permission, RoleId } from "@/auth/types/auth.types";
import type { AuthorizationSnapshot } from "@/auth/policies/accessPolicies";
import type {
  ApprovalRequest,
  CaseRecord,
  DocumentRecord,
  TaskRecord,
  User,
  Workflow,
} from "@/lib/resolve-store";

export interface AuthorizationContext {
  user: User | null;
  roleIds: RoleId[];
  permissionCodes?: ReadonlySet<string>;
  authorizedCaseIds?: ReadonlySet<string>;
}

const backendPermissionCodes: Record<Permission, string[]> = {
  "dashboard.view": ["DASHBOARD_READ"],
  "organizations.view": ["ORG_READ", "ORG_READ_ALL", "ORG_LIST"],
  "organizations.create": ["ORG_CREATE"],
  "organizations.edit": ["ORG_UPDATE", "ORG_UPDATE_ALL", "ORG_SUSPEND"],
  "organizations.delete": ["ORG_ARCHIVE"],
  "users.view": ["USER_READ"],
  "users.create": ["USER_CREATE"],
  "users.edit": ["USER_UPDATE"],
  "users.delete": ["USER_ARCHIVE"],
  "roles.view": ["ROLE_READ"],
  "roles.manage": ["ROLE_MANAGE"],
  "cases.view": ["CASE_READ"],
  "cases.create": ["CASE_CREATE"],
  "cases.edit": ["CASE_UPDATE"],
  "cases.assign": ["CASE_ASSIGN"],
  "cases.delete": ["CASE_ARCHIVE"],
  "case_tasks.view": ["TASK_READ"],
  "case_tasks.create": ["TASK_CREATE"],
  "case_tasks.edit": ["TASK_UPDATE"],
  "case_tasks.delete": ["TASK_DELETE"],
  "workflows.view": ["WORKFLOW_READ"],
  "workflows.create": ["WORKFLOW_CREATE"],
  "workflows.edit": ["WORKFLOW_UPDATE"],
  "workflows.manage": ["WORKFLOW_MANAGE"],
  "approvals.view": ["APPROVAL_READ"],
  "approvals.request": ["APPROVAL_REQUEST"],
  "approvals.approve": ["APPROVAL_APPROVE"],
  "approvals.reject": ["APPROVAL_REJECT"],
  "documents.view": ["DOCUMENT_READ"],
  "documents.upload": ["DOCUMENT_UPLOAD"],
  "documents.download": ["DOCUMENT_DOWNLOAD"],
  "documents.delete": ["DOCUMENT_DELETE"],
  "audit.view": ["AUDIT_READ"],
  "security.view": ["SECURITY_READ"],
};

export class AuthorizationService {
  constructor(private readonly snapshot: AuthorizationSnapshot) {}

  private isAssignedRole(context: AuthorizationContext, roleId: string): boolean {
    if (!context.user) return false;
    const normalizedRoleId = roleId.toLowerCase();
    return (
      context.roleIds.some((assignedRoleId) => assignedRoleId.toLowerCase() === normalizedRoleId) ||
      this.snapshot.userRoleAssignments.some(
        (assignment) =>
          assignment.userId.toLowerCase() === context.user?.id.toLowerCase() &&
          assignment.roleId.toLowerCase() === normalizedRoleId,
      )
    );
  }

  getRoleIds(userId: string): RoleId[] {
    const ids = this.snapshot.userRoleAssignments
      .filter((assignment) => assignment.userId === userId)
      .map((assignment) => assignment.roleId)
      .filter((roleId): roleId is RoleId => ROLE_CATALOG.some((role) => role.id === roleId));
    return [...new Set(ids)];
  }

  hasPermission(context: AuthorizationContext, permission: Permission): boolean {
    if (!context.user || context.user.status !== "active") return false;
    if (
      ["workflows.create", "workflows.edit", "workflows.manage"].includes(permission) &&
      !this.hasRole(context, "role-org-admin")
    ) {
      return false;
    }
    if (context.permissionCodes) {
      return backendPermissionCodes[permission].some((code) => context.permissionCodes?.has(code));
    }
    return context.roleIds.some(
      (roleId) => getRoleDefinition(roleId)?.permissions.includes(permission) ?? false,
    );
  }

  hasRole(context: AuthorizationContext, roleId: RoleId): boolean {
    return !!context.user && context.roleIds.includes(roleId);
  }

  canAccessOrganization(context: AuthorizationContext, organizationId: string): boolean {
    if (!context.user) return false;
    if (this.hasRole(context, "role-platform-admin")) return true;
    if (this.hasRole(context, "role-auditor")) {
      return !context.user.organizationId || context.user.organizationId === organizationId;
    }
    return context.user.organizationId === organizationId;
  }

  canAccessCase(context: AuthorizationContext, caseRecord: CaseRecord): boolean {
    if (!context.user || !this.hasPermission(context, "cases.view")) return false;
    if (this.hasRole(context, "role-platform-admin")) return true;
    if (
      caseRecord.organizationId &&
      !this.canAccessOrganization(context, caseRecord.organizationId)
    ) {
      return false;
    }
    if (context.authorizedCaseIds?.has(caseRecord.id)) return true;
    if (
      this.hasRole(context, "role-auditor") &&
      caseRecord.organizationId &&
      context.user.organizationId === caseRecord.organizationId
    ) {
      return true;
    }
    if (
      this.hasRole(context, "role-org-admin") &&
      caseRecord.organizationId &&
      context.user.organizationId === caseRecord.organizationId
    ) {
      return true;
    }
    const matchedAssignment =
      (!!caseRecord.ownerUserId && caseRecord.ownerUserId === context.user.id) ||
      (!!caseRecord.assignedUserId && caseRecord.assignedUserId === context.user.id) ||
      (caseRecord.assignedUserIds ?? []).includes(context.user.id) ||
      (!!caseRecord.assignedTeamId && caseRecord.assignedTeamId === context.user.teamId) ||
      (caseRecord.assignedTeamIds ?? []).includes(context.user.teamId ?? "") ||
      (!!caseRecord.assignedRoleId &&
        context.roleIds.includes(caseRecord.assignedRoleId as RoleId)) ||
      (caseRecord.assignedRoleIds ?? []).some((roleId) =>
        context.roleIds.includes(roleId as RoleId),
      ) ||
      (caseRecord.relatedUserIds ?? []).includes(context.user.id) ||
      (caseRecord.relatedRoleIds ?? []).some((roleId) =>
        context.roleIds.includes(roleId as RoleId),
      );
    if (
      caseRecord.ownerUserId ||
      caseRecord.assignedUserId ||
      (caseRecord.assignedUserIds?.length ?? 0) > 0 ||
      caseRecord.assignedTeamId ||
      (caseRecord.assignedTeamIds?.length ?? 0) > 0 ||
      caseRecord.assignedRoleId ||
      (caseRecord.assignedRoleIds?.length ?? 0) > 0 ||
      (caseRecord.relatedUserIds?.length ?? 0) > 0 ||
      (caseRecord.relatedRoleIds?.length ?? 0) > 0
    ) {
      return (
        matchedAssignment || (!!caseRecord.createdBy && caseRecord.createdBy === context.user.id)
      );
    }
    return !!caseRecord.createdBy && caseRecord.createdBy === context.user.id;
  }

  canAccessTask(context: AuthorizationContext, task: TaskRecord): boolean {
    if (!this.hasPermission(context, "case_tasks.view")) return false;
    if (
      context.user &&
      task.organizationId === context.user.organizationId &&
      task.assigneeUserId === context.user.id
    ) {
      return true;
    }
    const parent = this.snapshot.cases.find((caseRecord) => caseRecord.id === task.caseId);
    if (!parent || !this.canAccessCase(context, parent)) return false;
    if (this.hasRole(context, "role-platform-admin") || this.hasRole(context, "role-org-admin")) {
      return true;
    }
    if (this.hasRole(context, "role-auditor")) return true;
    if (!context.user) return false;
    if (task.createdBy === context.user.id) return true;
    if (task.assigneeUserId === context.user.id) return true;
    if (task.assigneeTeamId && task.assigneeTeamId === context.user.teamId) return true;
    if (task.assignedRoleId && context.roleIds.includes(task.assignedRoleId as RoleId)) {
      return true;
    }
    if ((task.assignedRoleIds ?? []).some((roleId) => context.roleIds.includes(roleId as RoleId))) {
      return true;
    }
    if ((task.relatedUserIds ?? []).includes(context.user.id)) return true;
    if ((task.relatedRoleIds ?? []).some((roleId) => context.roleIds.includes(roleId as RoleId))) {
      return true;
    }
    return false;
  }

  canAccessWorkflow(context: AuthorizationContext, workflow: Workflow): boolean {
    if (!this.hasPermission(context, "workflows.view")) return false;
    if (this.hasRole(context, "role-platform-admin")) return true;
    if (workflow.organizationId) {
      if (!this.canAccessOrganization(context, workflow.organizationId)) return false;
    }
    if (this.hasRole(context, "role-org-admin")) return true;
    if (this.hasRole(context, "role-auditor")) return true;
    if (!context.user) return false;
    if (workflow.createdBy === context.user.id) return true;
    if (workflow.assignedUserId === context.user.id) return true;
    if (
      (workflow.assignedRoleIds ?? []).some((roleId) => context.roleIds.includes(roleId as RoleId))
    ) {
      return true;
    }
    if ((workflow.relatedUserIds ?? []).includes(context.user.id)) return true;
    if (
      (workflow.relatedRoleIds ?? []).some((roleId) => context.roleIds.includes(roleId as RoleId))
    ) {
      return true;
    }
    return this.snapshot.cases.some(
      (caseRecord) =>
        caseRecord.workflowId === workflow.id && this.canAccessCase(context, caseRecord),
    );
  }

  canAccessApproval(context: AuthorizationContext, approval: ApprovalRequest): boolean {
    if (!context.user || !this.hasPermission(context, "approvals.view")) return false;
    if (this.hasRole(context, "role-platform-admin")) return true;
    if (approval.organizationId && !this.canAccessOrganization(context, approval.organizationId)) {
      return false;
    }
    if (this.hasRole(context, "role-org-admin") || this.hasRole(context, "role-auditor"))
      return true;
    if (approval.createdBy === context.user.id || approval.requestedByUserId === context.user.id) {
      return true;
    }
    if (
      approval.assignedUserId === context.user.id ||
      approval.approverUserId === context.user.id ||
      (approval.relatedUserIds ?? []).includes(context.user.id)
    ) {
      return true;
    }
    if (
      (!!approval.approvalRoleId && this.isAssignedRole(context, approval.approvalRoleId)) ||
      (approval.assignedRoleIds ?? []).some((roleId) => this.isAssignedRole(context, roleId)) ||
      (approval.relatedRoleIds ?? []).some((roleId) => this.isAssignedRole(context, roleId))
    ) {
      return true;
    }
    const parentCase = this.snapshot.cases.find((caseRecord) => caseRecord.id === approval.caseId);
    return parentCase ? this.canAccessCase(context, parentCase) : false;
  }

  canDecideApproval(context: AuthorizationContext, approval: ApprovalRequest): boolean {
    if (!context.user) return false;
    const userId = context.user.id.toLowerCase();
    if (
      [approval.approverUserId, approval.assignedUserId].some(
        (assignedUserId) => assignedUserId?.toLowerCase() === userId,
      )
    ) {
      return true;
    }
    const roleIds = [approval.approvalRoleId, ...(approval.assignedRoleIds ?? [])].filter(
      (roleId): roleId is string => Boolean(roleId),
    );
    return roleIds.some((roleId) => this.isAssignedRole(context, roleId));
  }

  canAccessDocument(context: AuthorizationContext, document: DocumentRecord): boolean {
    if (!this.hasPermission(context, "documents.view")) return false;
    if (this.hasRole(context, "role-platform-admin")) return true;
    if (document.organizationId && !this.canAccessOrganization(context, document.organizationId)) {
      return false;
    }
    const parent = this.snapshot.cases.find((caseRecord) => caseRecord.id === document.caseId);
    return parent ? this.canAccessCase(context, parent) : document.createdBy === context.user?.id;
  }

  canPerformAction(
    context: AuthorizationContext,
    permission: Permission,
    resource?: { organizationId?: string },
  ): boolean {
    if (!this.hasPermission(context, permission)) return false;
    return (
      !resource?.organizationId || this.canAccessOrganization(context, resource.organizationId)
    );
  }

  canViewRecord(
    context: AuthorizationContext,
    record: CaseRecord | TaskRecord | Workflow | ApprovalRequest | DocumentRecord,
  ): boolean {
    if ("workflowId" in record && "stageIndex" in record)
      return this.canAccessCase(context, record);
    if ("caseId" in record && "assignee" in record) return this.canAccessTask(context, record);
    if ("stages" in record) return this.canAccessWorkflow(context, record);
    if ("reason" in record && "status" in record) return this.canAccessApproval(context, record);
    if ("filename" in record) return this.canAccessDocument(context, record);
    return false;
  }

  canEditRecord(
    context: AuthorizationContext,
    record: CaseRecord | TaskRecord | Workflow | ApprovalRequest,
  ): boolean {
    if ("workflowId" in record && "stageIndex" in record) {
      const user = context.user;
      if (!user) return false;
      return (
        this.hasPermission(context, "cases.edit") &&
        (this.hasRole(context, "role-platform-admin") ||
          this.hasRole(context, "role-org-admin") ||
          record.createdBy === user.id ||
          record.assignedUserId === user.id ||
          (record.assignedUserIds ?? []).includes(user.id) ||
          record.assignedRoleIds?.some((roleId) => context.roleIds.includes(roleId as RoleId)) ||
          (!!record.assignedRoleId && context.roleIds.includes(record.assignedRoleId as RoleId)))
      );
    }
    if ("caseId" in record && "assignee" in record) {
      const isAdmin =
        this.hasRole(context, "role-platform-admin") || this.hasRole(context, "role-org-admin");
      return (
        this.hasPermission(context, "case_tasks.edit") &&
        this.canAccessTask(context, record) &&
        (isAdmin ||
          (record.assigneeUserId !== context.user?.id && record.createdBy === context.user?.id))
      );
    }
    if ("stages" in record) {
      return (
        this.hasRole(context, "role-org-admin") &&
        this.hasPermission(context, "workflows.edit") &&
        this.canAccessWorkflow(context, record)
      );
    }
    if ("reason" in record) {
      return (
        this.hasPermission(context, "approvals.approve") &&
        this.canAccessApproval(context, record) &&
        (record.assignedUserId === context.user?.id ||
          record.approverUserId === context.user?.id ||
          (!!record.approvalRoleId && context.roleIds.includes(record.approvalRoleId as RoleId)))
      );
    }
    return false;
  }

  getAccessibleRecords<
    T extends CaseRecord | TaskRecord | Workflow | ApprovalRequest | DocumentRecord,
  >(context: AuthorizationContext, records: readonly T[]): T[] {
    return records.filter((record) => this.canViewRecord(context, record));
  }

  canAccessFile(context: AuthorizationContext, fileId: string): boolean {
    const relationships = this.snapshot.attachmentRelationships.filter(
      (relationship) => relationship.fileId === fileId,
    );
    if (relationships.length === 0) return false;
    return relationships.some((relationship) => {
      if (relationship.entityType === "case") {
        const item = this.snapshot.cases.find(
          (caseRecord) => caseRecord.id === relationship.entityId,
        );
        return item ? this.canAccessCase(context, item) : false;
      }
      if (relationship.entityType === "document") {
        const item = this.snapshot.documents.find(
          (document) => document.id === relationship.entityId,
        );
        return item ? this.canAccessDocument(context, item) : false;
      }
      if (relationship.entityType === "case_task") {
        const item = this.snapshot.tasks.find((task) => task.id === relationship.entityId);
        return item ? this.canAccessTask(context, item) : false;
      }
      if (relationship.entityType === "workflow_task") {
        const task = this.snapshot.tasks.find((item) => item.id === relationship.entityId);
        if (task) return this.canAccessTask(context, task);
        const workflow = this.snapshot.workflows.find((item) =>
          item.stages.some((stage) =>
            stage.nodes.some((node) => node.id === relationship.entityId),
          ),
        );
        return workflow ? this.canAccessWorkflow(context, workflow) : false;
      }
      if (relationship.entityType === "workflow") {
        const item = this.snapshot.workflows.find(
          (workflow) => workflow.id === relationship.entityId,
        );
        return item ? this.canAccessWorkflow(context, item) : false;
      }
      if (relationship.entityType === "approval") {
        const item = this.snapshot.approvals.find(
          (approval) => approval.id === relationship.entityId,
        );
        return item ? this.canAccessApproval(context, item) : false;
      }
      return false;
    });
  }
}
