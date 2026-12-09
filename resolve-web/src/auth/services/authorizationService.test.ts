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

  it("denies an unrelated standard employee restricted case access", () => {
    expect(service.canAccessCase(context("employee"), cases[0]!)).toBe(false);
  });

  it("gives a super administrator platform-wide case access", () => {
    expect(service.canAccessCase(context("super"), cases[1]!)).toBe(true);
  });

  it("limits approval access to its assigned approver", () => {
    expect(service.canAccessApproval(context("approver"), approvals[0]!)).toBe(true);
    expect(service.canAccessApproval(context("employee"), approvals[0]!)).toBe(false);
  });

  it("provides auditors with permitted read-only case access", () => {
    expect(service.hasPermission(context("auditor"), "audit.view")).toBe(true);
    expect(service.hasPermission(context("auditor"), "cases.edit")).toBe(false);
  });

  it("inherits task access from its parent case", () => {
    expect(service.canAccessTask(context("analyst"), tasks[0]!)).toBe(true);
    expect(service.canAccessTask(context("employee"), tasks[0]!)).toBe(false);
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

  it("allows creator access when edit permission is also held", () => {
    expect(service.canAccessCase(context("analyst"), cases[2]!)).toBe(true);
  });

  it("denies records with missing ownership metadata", () => {
    expect(service.canAccessCase(context("super"), cases[3]!)).toBe(true);
    expect(service.canAccessCase(context("analyst"), cases[3]!)).toBe(false);
  });
});
