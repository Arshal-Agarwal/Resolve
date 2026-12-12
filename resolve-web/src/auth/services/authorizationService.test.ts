import { describe, expect, it } from "vitest";
import { AuthorizationService, type AuthorizationContext } from "./authorizationService";
import type { AuthorizationSnapshot } from "@/auth/policies/accessPolicies";
import type {
  CaseRecord,
  TaskRecord,
  ApprovalRequest,
  DocumentRecord,
  Workflow,
  User,
} from "@/lib/resolve-store";

const users: User[] = [
  {
    id: "super",
    name: "Super",
    email: "super@resolve.demo",
    role: "Administrator",
    status: "active",
    teamId: null,
    organizationId: "org-a",
  },
  {
    id: "analyst",
    name: "Priya",
    email: "priya@resolve.demo",
    role: "Investigator",
    status: "active",
    teamId: "team-sec",
    organizationId: "org-a",
  },
  {
    id: "approver",
    name: "Neha",
    email: "neha@resolve.demo",
    role: "Reviewer",
    status: "active",
    teamId: null,
    organizationId: "org-a",
  },
  {
    id: "auditor",
    name: "Karan",
    email: "karan@resolve.demo",
    role: "Reviewer",
    status: "active",
    teamId: null,
    organizationId: "org-b",
  },
  {
    id: "employee",
    name: "Ishita",
    email: "ishita@resolve.demo",
    role: "Reviewer",
    status: "active",
    teamId: null,
    organizationId: "org-a",
  },
];

const cases: CaseRecord[] = [
  {
    id: "case-sec",
    ref: "CASE-1",
    title: "Security case",
    summary: "",
    organizationId: "org-a",
    assignedRoleId: "role-security-analyst",
    assignedUserId: "analyst",
    workflowId: "wf",
    stageIndex: 0,
    status: "open",
    priority: "high",
    owner: "Priya",
    completed: [],
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "case-other",
    ref: "CASE-2",
    title: "Restricted case",
    summary: "",
    organizationId: "org-b",
    assignedRoleId: "role-case-manager",
    assignedUserId: "other",
    workflowId: "wf",
    stageIndex: 0,
    status: "open",
    priority: "medium",
    owner: "Other",
    completed: [],
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "case-created",
    ref: "CASE-3",
    title: "Creator case",
    summary: "",
    organizationId: "org-a",
    createdBy: "analyst",
    workflowId: "wf",
    stageIndex: 0,
    status: "open",
    priority: "medium",
    owner: "Priya",
    completed: [],
    createdAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "case-missing",
    ref: "CASE-4",
    title: "Missing ownership",
    summary: "",
    organizationId: "org-a",
    workflowId: "wf",
    stageIndex: 0,
    status: "open",
    priority: "medium",
    owner: "Unassigned",
    completed: [],
    createdAt: "2026-01-01T00:00:00Z",
  },
];
const tasks: TaskRecord[] = [
  {
    id: "task-1",
    caseId: "case-sec",
    organizationId: "org-a",
    assigneeUserId: "analyst",
    assignedRoleId: "role-security-analyst",
    title: "Review",
    description: "",
    status: "pending",
    priority: "high",
    assignee: "Priya",
    assigneeTeamId: "team-sec",
    dueDate: null,
    requiredForStage: true,
    dependsOnTaskId: null,
    completedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
];
const approvals: ApprovalRequest[] = [
  {
    id: "approval-1",
    caseId: "case-sec",
    organizationId: "org-a",
    approverUserId: "approver",
    approvalRoleId: "role-approval-manager",
    requestedBy: "Priya",
    approver: "Neha",
    status: "pending",
    reason: "Review",
    decisionNotes: null,
    createdAt: "2026-01-01T00:00:00Z",
    decidedAt: null,
    expiresAt: null,
  },
];
const documents: DocumentRecord[] = [
  {
    id: "document-1",
    caseId: "case-sec",
    organizationId: "org-a",
    filename: "evidence.pdf",
    mimeType: "application/pdf",
    sizeBytes: 100,
    uploadedBy: "Priya",
    createdAt: "2026-01-01T00:00:00Z",
    scanStatus: "clean",
  },
];
const workflows: Workflow[] = [
  {
    id: "wf",
    name: "Review",
    description: "",
    organizationId: "org-a",
    status: "active",
    stages: [],
    createdAt: "2026-01-01T00:00:00Z",
  },
];

const snapshot: AuthorizationSnapshot = {
  users,
  roles: [],
  userRoleAssignments: [
    { userId: "super", roleId: "role-platform-admin" },
    { userId: "analyst", roleId: "role-security-analyst" },
    { userId: "approver", roleId: "role-approval-manager" },
    { userId: "auditor", roleId: "role-auditor" },
    { userId: "employee", roleId: "role-standard-user" },
  ],
  cases,
  tasks,
  workflows,
  approvals,
  documents,
  attachmentRelationships: [],
};

const service = new AuthorizationService(snapshot);
const context = (userId: string): AuthorizationContext => {
  const user = users.find((item) => item.id === userId) ?? null;
  return { user, roleIds: service.getRoleIds(userId) };
};

describe("AuthorizationService", () => {
  it("allows a security analyst to access a role/user-assigned case", () => {
    expect(service.canAccessCase(context("analyst"), cases[0]!)).toBe(true);
  });

  it("allows access when the user appears after the first entry in a case assignment list", () => {
    const multiAssignedCase: CaseRecord = {
      ...cases[0]!,
      assignedUserId: "",
      assignedUserIds: ["someone-else", "analyst"],
    };

    expect(service.canAccessCase(context("analyst"), multiAssignedCase)).toBe(true);
  });

  it("allows cases already authorized by the backend even when role assignments are unavailable", () => {
    const employee = users.find((item) => item.id === "employee")!;
    const authorizedContext: AuthorizationContext = {
      user: employee,
      roleIds: [],
      permissionCodes: new Set(["CASE_READ"]),
      authorizedCaseIds: new Set(["case-sec"]),
    };

    expect(service.canAccessCase(authorizedContext, cases[0]!)).toBe(true);
  });

  it("allows an assigned task under a case authorized by the backend", () => {
    const analyst = users.find((item) => item.id === "analyst")!;
    const authorizedContext: AuthorizationContext = {
      user: analyst,
      roleIds: [],
      permissionCodes: new Set(["CASE_READ", "TASK_READ"]),
      authorizedCaseIds: new Set(["case-sec"]),
    };

    expect(service.canAccessTask(authorizedContext, tasks[0]!)).toBe(true);
  });

  it("allows a directly assigned task without exposing its inaccessible parent case", () => {
    const analyst = users.find((item) => item.id === "analyst")!;
    const assignedTaskContext: AuthorizationContext = {
      user: analyst,
      roleIds: [],
      permissionCodes: new Set(["TASK_READ"]),
    };

    expect(service.canAccessTask(assignedTaskContext, tasks[0]!)).toBe(true);
  });

  it("recognizes the case owner as an authorized related user", () => {
    const ownedCase: CaseRecord = {
      ...cases[0]!,
      assignedUserId: "",
      assignedUserIds: [],
      ownerUserId: "approver",
      assignedRoleId: "",
      assignedRoleIds: [],
    };

    expect(service.canAccessCase(context("approver"), ownedCase)).toBe(true);
  });

  it("denies an unrelated standard employee restricted case access", () => {
    expect(service.canAccessCase(context("employee"), cases[0]!)).toBe(false);
  });

  it("gives a super administrator platform-wide case access", () => {
    expect(service.canAccessCase(context("super"), cases[1]!)).toBe(true);
  });

  it("allows assigned case members to view approvals without granting decision access", () => {
    expect(service.canAccessApproval(context("approver"), approvals[0]!)).toBe(true);
    expect(service.canAccessApproval(context("analyst"), approvals[0]!)).toBe(true);
    expect(service.canAccessApproval(context("employee"), approvals[0]!)).toBe(false);
    expect(service.canDecideApproval(context("analyst"), approvals[0]!)).toBe(false);

    const teamCase: CaseRecord = {
      ...cases[0]!,
      assignedUserId: "",
      assignedUserIds: [],
      assignedTeamId: "",
      assignedTeamIds: ["team-sec"],
    };
    const teamService = new AuthorizationService({
      ...snapshot,
      cases: [teamCase, ...cases.slice(1)],
    });
    expect(teamService.canAccessApproval(context("analyst"), approvals[0]!)).toBe(true);
  });

  it("only lets the assigned user or role decide an approval", () => {
    expect(service.canDecideApproval(context("approver"), approvals[0]!)).toBe(true);
    expect(service.canDecideApproval(context("employee"), approvals[0]!)).toBe(false);
    expect(service.canDecideApproval(context("super"), approvals[0]!)).toBe(false);
    expect(
      service.canDecideApproval(context("approver"), {
        ...approvals[0]!,
        approverUserId: "",
      }),
    ).toBe(true);
  });

  it("does not grant case edit access to a security analyst", () => {
    expect(service.canEditRecord(context("analyst"), cases[0]!)).toBe(false);
  });

  it("does not let an assigned case owner edit a case created by an administrator", () => {
    const assignedCase = {
      ...cases[0]!,
      createdBy: "super",
      ownerUserId: "analyst",
      assignedUserId: "",
      assignedUserIds: [],
      assignedRoleId: "",
      assignedRoleIds: [],
    };
    const analystWithUpdatePermission: AuthorizationContext = {
      ...context("analyst"),
      permissionCodes: new Set(["CASE_UPDATE"]),
    };

    expect(service.canEditRecord(analystWithUpdatePermission, assignedCase)).toBe(false);
  });

  it("limits workflow definition edits to organization administrators", () => {
    const workflowManagerContext: AuthorizationContext = {
      ...context("analyst"),
      roleIds: ["role-workflow-manager"],
      permissionCodes: new Set(["WORKFLOW_UPDATE"]),
    };
    const organizationAdminContext: AuthorizationContext = {
      ...context("analyst"),
      roleIds: ["role-org-admin"],
      permissionCodes: new Set(["WORKFLOW_READ", "WORKFLOW_UPDATE"]),
    };
    const platformAdminContext: AuthorizationContext = {
      ...context("super"),
      permissionCodes: new Set(["WORKFLOW_READ", "WORKFLOW_UPDATE"]),
    };
    const workflow = {
      id: "workflow-1",
      organizationId: "org-a",
      name: "Review",
      description: "",
      status: "draft" as const,
      stages: [],
      createdAt: "",
    };

    expect(service.canEditRecord(workflowManagerContext, workflow)).toBe(false);
    expect(service.canEditRecord(platformAdminContext, workflow)).toBe(false);
    expect(service.canEditRecord(organizationAdminContext, workflow)).toBe(true);
    expect(
      service.canPerformAction(workflowManagerContext, "workflows.edit", {
        organizationId: workflow.organizationId,
      }),
    ).toBe(false);
    expect(
      service.canPerformAction(organizationAdminContext, "workflows.edit", {
        organizationId: workflow.organizationId,
      }),
    ).toBe(true);
  });

  it("recognizes membership in a custom approval role", () => {
    const customRoleService = new AuthorizationService({
      ...snapshot,
      userRoleAssignments: [
        ...snapshot.userRoleAssignments,
        { userId: "approver", roleId: "custom-approval-role" },
      ],
    });
    const roleApproval = {
      ...approvals[0]!,
      approverUserId: "",
      approvalRoleId: "custom-approval-role",
    };

    expect(customRoleService.canAccessApproval(context("approver"), roleApproval)).toBe(true);
    expect(customRoleService.canDecideApproval(context("approver"), roleApproval)).toBe(true);
  });

  it("provides auditors with permitted read-only case access", () => {
    expect(service.hasPermission(context("auditor"), "audit.view")).toBe(true);
    expect(service.hasPermission(context("auditor"), "cases.edit")).toBe(false);
  });

  it("inherits task access from its parent case", () => {
    expect(service.canAccessTask(context("analyst"), tasks[0]!)).toBe(true);
    expect(service.canAccessTask(context("employee"), tasks[0]!)).toBe(false);
  });

  it("allows an assigned user to access workflow-task attachment files", () => {
    const fileService = new AuthorizationService({
      ...snapshot,
      attachmentRelationships: [
        {
          id: "relationship-1",
          fileId: "file-1",
          entityType: "workflow_task",
          entityId: tasks[0]!.id,
          uploadedAt: "",
          uploadedBy: "admin",
        },
      ],
    });

    expect(fileService.canAccessFile(context("analyst"), "file-1")).toBe(true);
    expect(fileService.canAccessFile(context("employee"), "file-1")).toBe(false);
  });

  it("does not let a task assignee edit a task, even if they created it", () => {
    const assignedTask = {
      ...tasks[0]!,
      createdBy: "analyst",
      assigneeUserId: "analyst",
    };

    expect(service.canEditRecord(context("analyst"), assignedTask)).toBe(false);
  });

  it("denies unknown or inactive users", () => {
    expect(service.hasPermission(context("missing"), "cases.view")).toBe(false);
  });

  it("uses authenticated backend permission codes instead of prototype role grants", () => {
    const user = users.find((item) => item.id === "employee")!;
    const authenticatedContext: AuthorizationContext = {
      user,
      roleIds: [],
      permissionCodes: new Set(["CASE_READ"]),
    };

    expect(service.hasPermission(authenticatedContext, "cases.view")).toBe(true);
    expect(service.hasPermission(authenticatedContext, "cases.edit")).toBe(false);
  });

  it("maps approval requests to the authenticated backend permission", () => {
    const user = users.find((item) => item.id === "employee")!;
    const authenticatedContext: AuthorizationContext = {
      user,
      roleIds: [],
      permissionCodes: new Set(["APPROVAL_REQUEST"]),
    };

    expect(service.hasPermission(authenticatedContext, "approvals.request")).toBe(true);
  });

  it("maps platform organization list and cross-organization management permissions", () => {
    const platformContext: AuthorizationContext = {
      ...context("super"),
      roleIds: ["role-platform-admin"],
      permissionCodes: new Set(["ORG_LIST", "ORG_READ_ALL", "ORG_UPDATE_ALL", "ORG_SUSPEND"]),
    };

    expect(service.hasPermission(platformContext, "organizations.view")).toBe(true);
    expect(service.hasPermission(platformContext, "organizations.edit")).toBe(true);
  });

  it("allows creator access when edit permission is also held", () => {
    expect(service.canAccessCase(context("analyst"), cases[2]!)).toBe(true);
  });

  it("denies records with missing ownership metadata", () => {
    expect(service.canAccessCase(context("super"), cases[3]!)).toBe(true);
    expect(service.canAccessCase(context("analyst"), cases[3]!)).toBe(false);
  });
});
