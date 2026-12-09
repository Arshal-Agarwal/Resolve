export type DataScope = "platform" | "organization" | "team" | "assigned" | "related" | "self";

export type Permission =
  | "dashboard.view"
  | "organizations.view"
  | "organizations.create"
  | "organizations.edit"
  | "organizations.delete"
  | "users.view"
  | "users.create"
  | "users.edit"
  | "users.delete"
  | "roles.view"
  | "roles.manage"
  | "cases.view"
  | "cases.create"
  | "cases.edit"
  | "cases.assign"
  | "cases.delete"
  | "case_tasks.view"
  | "case_tasks.create"
  | "case_tasks.edit"
  | "case_tasks.delete"
  | "workflows.view"
  | "workflows.create"
  | "workflows.edit"
  | "workflows.manage"
  | "approvals.view"
  | "approvals.request"
  | "approvals.approve"
  | "approvals.reject"
  | "documents.view"
  | "documents.upload"
  | "documents.download"
  | "documents.delete"
  | "audit.view"
  | "security.view";

export type RoleId =
  | "role-platform-admin"
  | "role-org-admin"
  | "role-security-analyst"
  | "role-case-manager"
  | "role-workflow-manager"
  | "role-approval-manager"
  | "role-compliance-analyst"
  | "role-auditor"
  | "role-standard-user";

export interface RoleDefinition {
  id: RoleId;
  name: string;
  description: string;
  permissions: Permission[];
  dataScopes: DataScope[];
}
