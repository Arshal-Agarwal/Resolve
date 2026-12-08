import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AttachmentRelationship } from "@/types/file.types";
import { fileStorageService } from "@/services/fileStorageService";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NodeKind = "task" | "approval";

export interface WorkflowNode {
  id: string;
  kind: NodeKind;
  title: string;
  parentId: string | null;
}

export interface WorkflowStage {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  organizationId?: string;
  createdBy?: string;
  assignedUserId?: string;
  assignedRoleIds?: string[];
  relatedUserIds?: string[];
  relatedRoleIds?: string[];
  status: "active" | "draft" | "archived";
  stages: WorkflowStage[];
  createdAt: string;
}

export type CaseStatus = "open" | "in_review" | "blocked" | "resolved";

export interface CaseRecord {
  id: string;
  ref: string;
  title: string;
  summary: string;
  organizationId?: string;
  assignedRoleId?: string;
  assignedRoleIds?: string[];
  relatedUserIds?: string[];
  relatedRoleIds?: string[];
  assignedUserId?: string;
  assignedTeamId?: string;
  createdBy?: string;
  workflowId: string;
  stageIndex: number;
  status: CaseStatus;
  priority: "low" | "medium" | "high";
  owner: string;
  completed: string[];
  stageConviction?: string;
  createdAt: string;
}

export interface Comment {
  id: string;
  caseId: string;
  author: string;
  body: string;
  parentId: string | null;
  createdAt: string;
  isEdited: boolean;
}

export interface AuditEvent {
  id: string;
  caseId: string;
  actor: string;
  action: string;
  resourceType:
    | "case"
    | "task"
    | "approval"
    | "document"
    | "comment"
    | "stage"
    | "organization"
    | "user"
    | "team"
    | "role";
  resourceId: string;
  details: string;
  timestamp: string;
}

export interface DocumentRecord {
  id: string;
  caseId: string;
  organizationId?: string;
  createdBy?: string;
  fileId?: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
  scanStatus: "clean" | "pending" | "infected" | "failed";
}

export interface Notification {
  id: string;
  type: "case_assigned" | "approval_requested" | "case_resolved" | "mention";
  title: string;
  body: string;
  relatedResourceId: string;
  isRead: boolean;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  organizationId?: string;
  department?: string;
  role: "Administrator" | "Manager" | "Investigator" | "Reviewer" | "Unassigned";
  status: "active" | "disabled";
  teamId: string | null;
}

export interface Team {
  id: string;
  name: string;
  description: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
}

export interface ServiceStatus {
  name: string;
  status: "operational" | "degraded" | "offline";
  detail: string;
}

export interface PrototypeToast {
  id: string;
  title: string;
  description: string;
  tone: "success" | "info" | "danger";
}

export interface ApprovalRequest {
  id: string;
  caseId: string;
  organizationId?: string;
  requestedByUserId?: string;
  approverUserId?: string;
  approvalRoleId?: string;
  createdBy?: string;
  assignedUserId?: string;
  assignedRoleIds?: string[];
  relatedUserIds?: string[];
  relatedRoleIds?: string[];
  requestedBy: string;
  approver: string;
  status: "pending" | "approved" | "rejected" | "expired";
  reason: string;
  decisionNotes: string | null;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
}

export type TaskStatus = "pending" | "in_progress" | "completed" | "cancelled";

export interface TaskRecord {
  id: string;
  caseId: string;
  organizationId?: string;
  assigneeUserId?: string;
  assignedRoleId?: string;
  createdBy?: string;
  assignedRoleIds?: string[];
  relatedUserIds?: string[];
  relatedRoleIds?: string[];
  title: string;
  description: string;
  status: TaskStatus;
  priority: "low" | "medium" | "high";
  assignee: string;
  assigneeTeamId: string | null;
  dueDate: string | null;
  requiredForStage: boolean;
  dependsOnTaskId: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Permission {
  id: string;
  code: string;
  description: string;
}

export interface RoleRecord {
  id: string;
  name: string;
  description: string;
  isSystemRole: boolean;
  permissionIds: string[];
}

export interface UserRoleAssignment {
  userId: string;
  roleId: string;
  assignedAt: string;
}

// ---------------------------------------------------------------------------
// Store shape
// ---------------------------------------------------------------------------

interface StoreShape {
  organizations: Organization[];
  selectedOrganizationId: string;
  workflows: Workflow[];
  cases: CaseRecord[];
  comments: Comment[];
  auditEvents: AuditEvent[];
  documents: DocumentRecord[];
  attachmentRelationships: AttachmentRelationship[];
  notifications: Notification[];
  users: User[];
  teams: Team[];
  approvals: ApprovalRequest[];
  tasks: TaskRecord[];
  permissions: Permission[];
  roles: RoleRecord[];
  userRoleAssignments: UserRoleAssignment[];
  serviceStatuses: ServiceStatus[];
  toast: PrototypeToast | null;
  busyAction: string | null;
}

const KEY = "resolve.store.v7";

export const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------

function seed(): StoreShape {
  const now = Date.now();
  const iso = (offsetMin: number) => new Date(now - offsetMin * 60_000).toISOString();

  const organizations: Organization[] = [
    {
      id: "org-apex",
      name: "Apex Financial Services",
      slug: "apex-financial",
      status: "ACTIVE",
      createdAt: iso(525600),
    },
    {
      id: "org-meridian",
      name: "Meridian Healthcare Group",
      slug: "meridian-health",
      status: "ACTIVE",
      createdAt: iso(438000),
    },
  ];

  const users: User[] = [
    {
      id: "u-ananya",
      name: "Ananya Sharma",
      email: "ananya.sharma@resolve.demo",
      role: "Administrator",
      status: "active",
      teamId: "t-1",
      organizationId: "org-apex",
      department: "Information Security",
    },
    {
      id: "u-rohan",
      name: "Rohan Mehta",
      email: "rohan.mehta@resolve.demo",
      role: "Manager",
      status: "active",
      teamId: "t-1",
      organizationId: "org-apex",
      department: "Governance, Risk & Compliance",
    },
    {
      id: "u-priya",
      name: "Priya Nair",
      email: "priya.nair@resolve.demo",
      role: "Investigator",
      status: "active",
      teamId: "t-2",
      organizationId: "org-apex",
      department: "Security Operations",
    },
    {
      id: "u-arjun",
      name: "Arjun Deshmukh",
      email: "arjun.deshmukh@resolve.demo",
      role: "Manager",
      status: "active",
      teamId: "t-3",
      organizationId: "org-apex",
      department: "Identity & Access Management",
    },
    {
      id: "u-neha",
      name: "Neha Kulkarni",
      email: "neha.kulkarni@resolve.demo",
      role: "Reviewer",
      status: "active",
      teamId: "t-3",
      organizationId: "org-apex",
      department: "Governance, Risk & Compliance",
    },
    {
      id: "u-karan",
      name: "Karan Malhotra",
      email: "karan.malhotra@resolve.demo",
      role: "Reviewer",
      status: "active",
      teamId: null,
      organizationId: "org-meridian",
      department: "Internal Audit",
    },
    {
      id: "u-ishita",
      name: "Ishita Rao",
      email: "ishita.rao@resolve.demo",
      role: "Reviewer",
      status: "active",
      teamId: null,
      organizationId: "org-apex",
      department: "Human Resources",
    },
  ];

  const teams: Team[] = [
    {
      id: "t-1",
      name: "Governance, Risk & Compliance",
      description: "Handles access governance and compliance cases.",
    },
    {
      id: "t-2",
      name: "Security Operations",
      description: "Investigates security alerts and suspicious access.",
    },
    {
      id: "t-3",
      name: "Identity & Access Management",
      description: "Owns privileged access review and remediation.",
    },
  ];

  const wf1: Workflow = {
    id: "wf-investigation",
    name: "Privileged Access Review",
    description: "Validate privileged access, collect evidence, and obtain required approvals.",
    organizationId: "org-apex",
    createdBy: "u-rohan",
    assignedUserId: "u-arjun",
    assignedRoleIds: ["role-workflow-manager", "role-case-manager"],
    relatedRoleIds: ["role-security-analyst"],
    status: "active",
    createdAt: iso(60000),
    stages: [
      {
        id: "st-1",
        name: "Created",
        description: "Case opened and triaged",
        nodes: [
          { id: "n-1", kind: "task", title: "Validate requester identity", parentId: null },
          { id: "n-2", kind: "task", title: "Review assigned privileges", parentId: "n-1" },
        ],
      },
      {
        id: "st-2",
        name: "Assigned to Investigator",
        description: "Ownership and SLA set",
        nodes: [
          { id: "n-3", kind: "task", title: "Select lead investigator", parentId: null },
          { id: "n-4", kind: "task", title: "Set SLA deadline", parentId: null },
        ],
      },
      {
        id: "st-3",
        name: "Investigation",
        description: "Evidence gathering and findings",
        nodes: [
          { id: "n-5", kind: "task", title: "Collect supporting evidence", parentId: null },
          { id: "n-6", kind: "task", title: "Verify access justification", parentId: "n-5" },
          { id: "n-7", kind: "approval", title: "Lead sign-off", parentId: null },
        ],
      },
      {
        id: "st-4",
        name: "Submitted for Review",
        description: "Packaged for manager review",
        nodes: [{ id: "n-8", kind: "approval", title: "Manager approval", parentId: null }],
      },
      {
        id: "st-5",
        name: "Resolved",
        description: "Audit trail sealed",
        nodes: [{ id: "n-9", kind: "task", title: "Archive case file", parentId: null }],
      },
    ],
  };

  const wf2: Workflow = {
    id: "wf-dispute",
    name: "Access Revocation Process",
    description: "Confirm and execute timely removal of elevated access.",
    organizationId: "org-apex",
    createdBy: "u-arjun",
    assignedUserId: "u-arjun",
    assignedRoleIds: ["role-workflow-manager", "role-case-manager"],
    status: "draft",
    createdAt: iso(50000),
    stages: [
      {
        id: "st-d1",
        name: "Intake",
        description: "Dispute logged",
        nodes: [
          { id: "n-d1", kind: "task", title: "Capture transaction reference", parentId: null },
        ],
      },
      {
        id: "st-d2",
        name: "Finance Review",
        description: "Amount verified",
        nodes: [
          { id: "n-d2", kind: "task", title: "Verify ledger entry", parentId: null },
          { id: "n-d3", kind: "approval", title: "Finance sign-off", parentId: null },
        ],
      },
      {
        id: "st-d3",
        name: "Closed",
        description: "Outcome recorded",
        nodes: [{ id: "n-d4", kind: "task", title: "Notify customer", parentId: null }],
      },
    ],
  };

  const wf3: Workflow = {
    id: "wf-audit",
    name: "Quarterly Access Certification",
    description: "Certify user access and exceptions with evidence-based sign-off.",
    organizationId: "org-meridian",
    createdBy: "u-rohan",
    assignedUserId: "u-neha",
    assignedRoleIds: ["role-workflow-manager", "role-compliance-analyst"],
    relatedRoleIds: ["role-auditor"],
    status: "active",
    createdAt: iso(40000),
    stages: [
      {
        id: "st-a1",
        name: "Planning",
        description: "Scope and timeline",
        nodes: [
          { id: "n-a1", kind: "task", title: "Define audit scope", parentId: null },
          { id: "n-a2", kind: "task", title: "Assign audit team", parentId: null },
        ],
      },
      {
        id: "st-a2",
        name: "Fieldwork",
        description: "Evidence collection",
        nodes: [
          { id: "n-a3", kind: "task", title: "Collect control evidence", parentId: null },
          { id: "n-a4", kind: "task", title: "Interview process owners", parentId: null },
          { id: "n-a5", kind: "approval", title: "Lead auditor sign-off", parentId: null },
        ],
      },
      {
        id: "st-a3",
        name: "Reporting",
        description: "Findings and recommendations",
        nodes: [
          { id: "n-a6", kind: "task", title: "Draft audit report", parentId: null },
          { id: "n-a7", kind: "approval", title: "Committee approval", parentId: null },
        ],
      },
      {
        id: "st-a4",
        name: "Closed",
        description: "Remediation tracked",
        nodes: [{ id: "n-a8", kind: "task", title: "Log remediation actions", parentId: null }],
      },
    ],
  };

  const cases: CaseRecord[] = [
    {
      id: "c-1",
      ref: "CASE-2041",
      title: "Suspicious Privileged Access Activity",
      summary: "An unapproved privileged role was assigned to a production support account.",
      workflowId: wf1.id,
      stageIndex: 2,
      status: "in_review",
      priority: "high",
      owner: "Ananya Sharma",
      organizationId: "org-apex",
      assignedUserId: "u-ananya",
      assignedRoleId: "role-security-analyst",
      assignedRoleIds: ["role-security-analyst"],
      relatedUserIds: ["u-ananya", "u-priya"],
      relatedRoleIds: ["role-security-analyst"],
      assignedTeamId: "t-2",
      createdBy: "u-ananya",
      completed: ["n-1", "n-2", "n-3", "n-4", "n-5"],
      createdAt: iso(4320),
    },
    {
      id: "c-2",
      ref: "CASE-2042",
      title: "Unusual Authentication Pattern",
      summary: "Repeated privileged sign-ins were detected outside the approved access window.",
      workflowId: wf1.id,
      stageIndex: 1,
      status: "open",
      priority: "high",
      owner: "Priya Nair",
      organizationId: "org-apex",
      assignedUserId: "u-priya",
      assignedRoleId: "role-security-analyst",
      assignedRoleIds: ["role-security-analyst"],
      relatedUserIds: ["u-priya"],
      relatedRoleIds: ["role-security-analyst"],
      assignedTeamId: "t-2",
      createdBy: "u-arjun",
      completed: ["n-1", "n-2"],
      createdAt: iso(2880),
    },
    {
      id: "c-3",
      ref: "CASE-2043",
      title: "Inactive Account with Elevated Privileges",
      summary: "An inactive user account retained database administration privileges.",
      workflowId: wf2.id,
      stageIndex: 1,
      status: "blocked",
      priority: "medium",
      owner: "Arjun Deshmukh",
      organizationId: "org-apex",
      assignedUserId: "u-arjun",
      assignedRoleId: "role-case-manager",
      assignedRoleIds: ["role-case-manager"],
      relatedUserIds: ["u-arjun"],
      relatedRoleIds: ["role-case-manager"],
      assignedTeamId: "t-3",
      createdBy: "u-arjun",
      completed: ["n-d1"],
      createdAt: iso(1440),
    },
    {
      id: "c-4",
      ref: "CASE-2044",
      title: "Access Review Exception",
      summary: "Quarterly certification identified an unresolved entitlement exception.",
      workflowId: wf3.id,
      stageIndex: 1,
      status: "open",
      priority: "medium",
      owner: "Neha Kulkarni",
      organizationId: "org-meridian",
      assignedUserId: "u-neha",
      assignedRoleId: "role-compliance-analyst",
      assignedRoleIds: ["role-compliance-analyst"],
      relatedUserIds: ["u-neha"],
      relatedRoleIds: ["role-compliance-analyst"],
      assignedTeamId: "t-1",
      createdBy: "u-rohan",
      completed: ["n-a1"],
      createdAt: iso(720),
    },
    {
      id: "c-5",
      ref: "CASE-2045",
      title: "Policy Violation Investigation",
      summary: "An identity administrator bypassed the standard access approval process.",
      workflowId: wf1.id,
      stageIndex: 0,
      status: "open",
      priority: "high",
      owner: "Priya Nair",
      organizationId: "org-apex",
      assignedUserId: "u-priya",
      assignedRoleId: "role-security-analyst",
      assignedRoleIds: ["role-security-analyst"],
      relatedUserIds: ["u-priya"],
      relatedRoleIds: ["role-security-analyst"],
      assignedTeamId: "t-2",
      createdBy: "u-rohan",
      completed: [],
      createdAt: iso(180),
    },
    {
      id: "c-6",
      ref: "CASE-2040",
      title: "Privileged Account Misconfiguration",
      summary: "A service account was granted broader permissions than documented.",
      workflowId: wf1.id,
      stageIndex: 4,
      status: "resolved",
      priority: "high",
      owner: "Ananya Sharma",
      organizationId: "org-apex",
      assignedUserId: "u-ananya",
      assignedRoleId: "role-case-manager",
      assignedRoleIds: ["role-case-manager"],
      relatedUserIds: ["u-ananya"],
      relatedRoleIds: ["role-case-manager"],
      assignedTeamId: "t-1",
      createdBy: "u-ananya",
      completed: ["n-1", "n-2", "n-3", "n-4", "n-5", "n-6", "n-7", "n-8", "n-9"],
      createdAt: iso(10000),
    },
  ];

  const comments: Comment[] = [
    {
      id: "cm-1",
      caseId: "c-1",
      author: "Ananya Sharma",
      body: "Finance confirmed the invoice discrepancy. Vendor was overcharging for Q3 services.",
      parentId: null,
      createdAt: iso(3000),
      isEdited: false,
    },
    {
      id: "cm-2",
      caseId: "c-1",
      author: "Neha Kulkarni",
      body: "Good catch. Let's escalate this to the vendor relationship team after sign-off.",
      parentId: "cm-1",
      createdAt: iso(2880),
      isEdited: false,
    },
    {
      id: "cm-3",
      caseId: "c-1",
      author: "Ananya Sharma",
      body: "Evidence package is ready for review. Includes email trail and ledger screenshots.",
      parentId: null,
      createdAt: iso(1200),
      isEdited: false,
    },
    {
      id: "cm-4",
      caseId: "c-2",
      author: "Priya Nair",
      body: "IP addresses trace to a known botnet range. Isolating the affected nodes now.",
      parentId: null,
      createdAt: iso(2400),
      isEdited: false,
    },
    {
      id: "cm-5",
      caseId: "c-2",
      author: "Rohan Mehta",
      body: "I can help with the forensic analysis. Sending you the log extraction tool.",
      parentId: "cm-4",
      createdAt: iso(2100),
      isEdited: false,
    },
    {
      id: "cm-6",
      caseId: "c-3",
      author: "Arjun Deshmukh",
      body: "Blocked on finance sign-off. The ledger entry has a discrepancy of $89.50 that needs clarification first.",
      parentId: null,
      createdAt: iso(600),
      isEdited: false,
    },
    {
      id: "cm-7",
      caseId: "c-5",
      author: "Priya Nair",
      body: "Initial triage: all three emails share the same sender domain. Likely a coordinated campaign.",
      parentId: null,
      createdAt: iso(90),
      isEdited: false,
    },
  ];

  const auditEvents: AuditEvent[] = [
    {
      id: "ae-1",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Case created",
      resourceType: "case",
      resourceId: "c-1",
      details: "Case opened with priority HIGH",
      timestamp: iso(4320),
    },
    {
      id: "ae-2",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-1",
      details: "Log incident details",
      timestamp: iso(4200),
    },
    {
      id: "ae-3",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-2",
      details: "Tag severity level",
      timestamp: iso(4150),
    },
    {
      id: "ae-4",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Stage advanced",
      resourceType: "stage",
      resourceId: "st-2",
      details: "Moved to: Assigned to Investigator",
      timestamp: iso(4000),
    },
    {
      id: "ae-5",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-3",
      details: "Select lead investigator",
      timestamp: iso(3800),
    },
    {
      id: "ae-6",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Stage advanced",
      resourceType: "stage",
      resourceId: "st-3",
      details: "Moved to: Investigation",
      timestamp: iso(3500),
    },
    {
      id: "ae-7",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-5",
      details: "Collect evidence logs",
      timestamp: iso(3000),
    },
    {
      id: "ae-8",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Comment added",
      resourceType: "comment",
      resourceId: "cm-1",
      details: "Finance confirmed the invoice discrepancy",
      timestamp: iso(3000),
    },
    {
      id: "ae-9",
      caseId: "c-1",
      actor: "Neha Kulkarni",
      action: "Comment added",
      resourceType: "comment",
      resourceId: "cm-2",
      details: "Escalate to vendor relationship team",
      timestamp: iso(2880),
    },
    {
      id: "ae-10",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Approval requested",
      resourceType: "approval",
      resourceId: "ap-1",
      details: "Lead sign-off requested from Neha Kulkarni",
      timestamp: iso(2400),
    },
    {
      id: "ae-11",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Status changed",
      resourceType: "case",
      resourceId: "c-1",
      details: "open -> in_review",
      timestamp: iso(2400),
    },
    {
      id: "ae-12",
      caseId: "c-1",
      actor: "Ananya Sharma",
      action: "Document uploaded",
      resourceType: "document",
      resourceId: "d-1",
      details: "evidence_package.pdf (2.4 MB)",
      timestamp: iso(1200),
    },
    {
      id: "ae-13",
      caseId: "c-2",
      actor: "Priya Nair",
      action: "Case created",
      resourceType: "case",
      resourceId: "c-2",
      details: "Case opened with priority HIGH",
      timestamp: iso(2880),
    },
    {
      id: "ae-14",
      caseId: "c-2",
      actor: "Priya Nair",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-1",
      details: "Log incident details",
      timestamp: iso(2800),
    },
    {
      id: "ae-15",
      caseId: "c-2",
      actor: "Priya Nair",
      action: "Stage advanced",
      resourceType: "stage",
      resourceId: "st-2",
      details: "Moved to: Assigned to Investigator",
      timestamp: iso(2500),
    },
    {
      id: "ae-16",
      caseId: "c-2",
      actor: "Priya Nair",
      action: "Comment added",
      resourceType: "comment",
      resourceId: "cm-4",
      details: "IP addresses trace to botnet range",
      timestamp: iso(2400),
    },
    {
      id: "ae-17",
      caseId: "c-3",
      actor: "Arjun Deshmukh",
      action: "Case created",
      resourceType: "case",
      resourceId: "c-3",
      details: "Case opened with priority MEDIUM",
      timestamp: iso(1440),
    },
    {
      id: "ae-18",
      caseId: "c-3",
      actor: "Arjun Deshmukh",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-d1",
      details: "Capture transaction reference",
      timestamp: iso(1300),
    },
    {
      id: "ae-19",
      caseId: "c-3",
      actor: "Arjun Deshmukh",
      action: "Status changed",
      resourceType: "case",
      resourceId: "c-3",
      details: "open -> blocked",
      timestamp: iso(600),
    },
    {
      id: "ae-20",
      caseId: "c-5",
      actor: "Priya Nair",
      action: "Case created",
      resourceType: "case",
      resourceId: "c-5",
      details: "Case opened with priority HIGH",
      timestamp: iso(180),
    },
    {
      id: "ae-21",
      caseId: "c-6",
      actor: "Ananya Sharma",
      action: "Case resolved",
      resourceType: "case",
      resourceId: "c-6",
      details: "All stages completed. Audit trail sealed.",
      timestamp: iso(8000),
    },
    {
      id: "ae-22",
      caseId: "c-4",
      actor: "Rohan Mehta",
      action: "Case created",
      resourceType: "case",
      resourceId: "c-4",
      details: "Case opened with priority MEDIUM",
      timestamp: iso(720),
    },
    {
      id: "ae-23",
      caseId: "c-4",
      actor: "Rohan Mehta",
      action: "Task completed",
      resourceType: "task",
      resourceId: "n-a1",
      details: "Define audit scope",
      timestamp: iso(600),
    },
  ];

  const documents: DocumentRecord[] = [
    {
      id: "d-1",
      caseId: "c-1",
      organizationId: "org-apex",
      createdBy: "u-ananya",
      filename: "Privileged_Access_Request.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2412544,
      uploadedBy: "Ananya Sharma",
      createdAt: iso(1200),
      scanStatus: "clean",
    },
    {
      id: "d-2",
      caseId: "c-1",
      organizationId: "org-apex",
      createdBy: "u-ananya",
      filename: "Compliance_Assessment.csv",
      mimeType: "text/csv",
      sizeBytes: 184320,
      uploadedBy: "Ananya Sharma",
      createdAt: iso(1100),
      scanStatus: "clean",
    },
    {
      id: "d-3",
      caseId: "c-2",
      organizationId: "org-apex",
      createdBy: "u-priya",
      filename: "Security_Incident_Evidence.csv",
      mimeType: "text/csv",
      sizeBytes: 5120000,
      uploadedBy: "Priya Nair",
      createdAt: iso(2400),
      scanStatus: "clean",
    },
    {
      id: "d-4",
      caseId: "c-2",
      organizationId: "org-apex",
      createdBy: "u-priya",
      filename: "Investigation_Summary.pdf",
      mimeType: "application/pdf",
      sizeBytes: 45056,
      uploadedBy: "Priya Nair",
      createdAt: iso(200),
      scanStatus: "pending",
    },
    {
      id: "d-5",
      caseId: "c-3",
      organizationId: "org-apex",
      createdBy: "u-arjun",
      filename: "Access_Review_Report_Q4.pdf",
      mimeType: "application/pdf",
      sizeBytes: 88064,
      uploadedBy: "Arjun Deshmukh",
      createdAt: iso(1300),
      scanStatus: "clean",
    },
    {
      id: "d-6",
      caseId: "c-4",
      filename: "Access_Provisioning_Template.pdf",
      mimeType: "application/pdf",
      sizeBytes: 312448,
      uploadedBy: "Rohan Mehta",
      createdAt: iso(600),
      scanStatus: "clean",
    },
  ];

  const notifications: Notification[] = [
    {
      id: "nt-1",
      type: "approval_requested",
      title: "Approval needed: Lead sign-off",
      body: "Ananya Sharma requested your sign-off on CASE-2041 (Suspicious Privileged Access Activity).",
      relatedResourceId: "c-1",
      isRead: false,
      createdAt: iso(2400),
    },
    {
      id: "nt-2",
      type: "case_assigned",
      title: "New case assigned",
      body: "You have been assigned to CASE-2045 (Phishing report — finance department).",
      relatedResourceId: "c-5",
      isRead: false,
      createdAt: iso(180),
    },
    {
      id: "nt-3",
      type: "mention",
      title: "You were mentioned",
      body: "Neha Kulkarni mentioned you in a comment on CASE-2041.",
      relatedResourceId: "c-1",
      isRead: false,
      createdAt: iso(2880),
    },
    {
      id: "nt-4",
      type: "case_resolved",
      title: "Case resolved",
      body: "CASE-2040 (Insider trading allegation — Q2) has been resolved.",
      relatedResourceId: "c-6",
      isRead: true,
      createdAt: iso(8000),
    },
  ];

  const approvals: ApprovalRequest[] = [
    {
      id: "ap-1",
      caseId: "c-1",
      organizationId: "org-apex",
      requestedByUserId: "u-ananya",
      approverUserId: "u-neha",
      approvalRoleId: "role-approval-manager",
      createdBy: "u-ananya",
      assignedUserId: "u-neha",
      assignedRoleIds: ["role-approval-manager"],
      relatedUserIds: ["u-ananya", "u-neha"],
      requestedBy: "Ananya Sharma",
      approver: "Neha Kulkarni",
      status: "pending",
      reason: "Lead investigator sign-off required before manager review.",
      decisionNotes: null,
      createdAt: iso(2400),
      decidedAt: null,
      expiresAt: iso(-2880),
    },
    {
      id: "ap-2",
      caseId: "c-3",
      organizationId: "org-apex",
      requestedByUserId: "u-arjun",
      approverUserId: "u-neha",
      approvalRoleId: "role-approval-manager",
      createdBy: "u-arjun",
      assignedUserId: "u-neha",
      assignedRoleIds: ["role-approval-manager"],
      relatedUserIds: ["u-arjun", "u-neha"],
      requestedBy: "Arjun Deshmukh",
      approver: "Neha Kulkarni",
      status: "pending",
      reason: "Finance sign-off needed to unblock duplicate charge refund.",
      decisionNotes: null,
      createdAt: iso(600),
      decidedAt: null,
      expiresAt: iso(-4320),
    },
    {
      id: "ap-3",
      caseId: "c-6",
      organizationId: "org-apex",
      requestedByUserId: "u-ananya",
      approverUserId: "u-neha",
      approvalRoleId: "role-approval-manager",
      createdBy: "u-ananya",
      assignedUserId: "u-neha",
      assignedRoleIds: ["role-approval-manager"],
      relatedUserIds: ["u-ananya", "u-neha"],
      requestedBy: "Ananya Sharma",
      approver: "Neha Kulkarni",
      status: "approved",
      reason: "All evidence reviewed and findings confirmed.",
      decisionNotes: "Approved — no further action required.",
      createdAt: iso(9000),
      decidedAt: iso(8500),
      expiresAt: null,
    },
  ];

  const tasks: TaskRecord[] = [
    {
      id: "task-1",
      caseId: "c-1",
      organizationId: "org-apex",
      assigneeUserId: "u-ananya",
      assignedRoleId: "role-security-analyst",
      createdBy: "u-ananya",
      assignedRoleIds: ["role-security-analyst"],
      relatedUserIds: ["u-ananya", "u-priya"],
      title: "Collect supporting evidence",
      description: "Export authentication logs and the approved access justification.",
      status: "in_progress",
      priority: "high",
      assignee: "Ananya Sharma",
      assigneeTeamId: "t-1",
      dueDate: iso(-1440),
      requiredForStage: true,
      dependsOnTaskId: null,
      completedAt: null,
      createdAt: iso(4200),
    },
    {
      id: "task-2",
      caseId: "c-1",
      organizationId: "org-apex",
      assigneeUserId: "u-neha",
      assignedRoleId: "role-approval-manager",
      createdBy: "u-ananya",
      assignedRoleIds: ["role-approval-manager"],
      relatedUserIds: ["u-neha"],
      title: "Obtain manager approval",
      description: "Record the reviewer findings and required manager sign-off.",
      status: "pending",
      priority: "high",
      assignee: "Neha Kulkarni",
      assigneeTeamId: "t-3",
      dueDate: iso(-2880),
      requiredForStage: true,
      dependsOnTaskId: "task-1",
      completedAt: null,
      createdAt: iso(3600),
    },
    {
      id: "task-3",
      caseId: "c-2",
      organizationId: "org-apex",
      assigneeUserId: "u-priya",
      assignedRoleId: "role-security-analyst",
      createdBy: "u-rohan",
      assignedRoleIds: ["role-security-analyst"],
      relatedUserIds: ["u-priya"],
      title: "Confirm access revocation",
      description: "Verify elevated permissions were removed across all required systems.",
      status: "in_progress",
      priority: "high",
      assignee: "Priya Nair",
      assigneeTeamId: "t-2",
      dueDate: iso(-720),
      requiredForStage: true,
      dependsOnTaskId: null,
      completedAt: null,
      createdAt: iso(2700),
    },
    {
      id: "task-4",
      caseId: "c-3",
      organizationId: "org-apex",
      assigneeUserId: "u-arjun",
      assignedRoleId: "role-case-manager",
      createdBy: "u-arjun",
      assignedRoleIds: ["role-case-manager"],
      relatedUserIds: ["u-arjun"],
      title: "Verify access justification",
      description: "Confirm the entitlement is required for the user's approved role.",
      status: "pending",
      priority: "medium",
      assignee: "Arjun Deshmukh",
      assigneeTeamId: "t-3",
      dueDate: iso(-1800),
      requiredForStage: true,
      dependsOnTaskId: null,
      completedAt: null,
      createdAt: iso(1300),
    },
    {
      id: "task-5",
      caseId: "c-4",
      organizationId: "org-meridian",
      assigneeUserId: "u-neha",
      assignedRoleId: "role-compliance-analyst",
      createdBy: "u-rohan",
      assignedRoleIds: ["role-compliance-analyst"],
      relatedUserIds: ["u-neha"],
      title: "Validate policy compliance",
      description: "Review quarterly certification controls and documented exceptions.",
      status: "completed",
      priority: "medium",
      assignee: "Neha Kulkarni",
      assigneeTeamId: "t-2",
      dueDate: iso(-180),
      requiredForStage: true,
      dependsOnTaskId: null,
      completedAt: iso(600),
      createdAt: iso(720),
    },
  ];

  const permissions: Permission[] = [
    { id: "perm-case-read", code: "CASE_READ", description: "View cases and case lists." },
    { id: "perm-case-create", code: "CASE_CREATE", description: "Create cases." },
    { id: "perm-case-update", code: "CASE_UPDATE", description: "Update case fields." },
    { id: "perm-case-approve", code: "CASE_APPROVE", description: "Approve or reject cases." },
    { id: "perm-task", code: "TASK_MANAGE", description: "Create and manage tasks." },
    { id: "perm-doc-upload", code: "DOCUMENT_UPLOAD", description: "Upload case documents." },
    { id: "perm-user", code: "USER_MANAGE", description: "Create and manage users." },
    { id: "perm-team", code: "TEAM_MANAGE", description: "Create and manage teams." },
    { id: "perm-role", code: "ROLE_MANAGE", description: "Manage roles and assignments." },
    { id: "perm-audit", code: "AUDIT_READ", description: "Read immutable audit records." },
  ];

  const roles: RoleRecord[] = [
    {
      id: "role-platform-admin",
      name: "PLATFORM_SUPER_ADMIN",
      description: "Platform-wide administration and oversight.",
      isSystemRole: true,
      permissionIds: permissions.map((permission) => permission.id),
    },
    {
      id: "role-org-admin",
      name: "ORG_ADMIN",
      description: "Manages users, teams, roles and operations within an organization.",
      isSystemRole: true,
      permissionIds: permissions
        .filter((permission) => permission.id !== "perm-role")
        .map((permission) => permission.id),
    },
    {
      id: "role-security-analyst",
      name: "SECURITY_OPERATIONS_ANALYST",
      description: "Investigates assigned security cases and supporting evidence.",
      isSystemRole: true,
      permissionIds: [
        "perm-case-read",
        "perm-case-update",
        "perm-task",
        "perm-doc-upload",
        "perm-audit",
      ],
    },
    {
      id: "role-case-manager",
      name: "CASE_MANAGER",
      description: "Manages case, task, document and approval work.",
      isSystemRole: true,
      permissionIds: [
        "perm-case-read",
        "perm-case-create",
        "perm-case-update",
        "perm-case-approve",
        "perm-task",
        "perm-doc-upload",
        "perm-audit",
      ],
    },
    {
      id: "role-workflow-manager",
      name: "WORKFLOW_MANAGER",
      description: "Creates and manages workflows and workflow tasks.",
      isSystemRole: true,
      permissionIds: ["perm-case-read", "perm-task", "perm-doc-upload", "perm-audit"],
    },
    {
      id: "role-approval-manager",
      name: "APPROVAL_MANAGER",
      description: "Approves or rejects requests assigned to the user or approval role.",
      isSystemRole: true,
      permissionIds: ["perm-case-read", "perm-case-approve", "perm-doc-upload", "perm-audit"],
    },
    {
      id: "role-compliance-analyst",
      name: "COMPLIANCE_ANALYST",
      description: "Reviews compliance cases, documents and reports.",
      isSystemRole: true,
      permissionIds: [
        "perm-case-read",
        "perm-case-update",
        "perm-task",
        "perm-doc-upload",
        "perm-audit",
      ],
    },
    {
      id: "role-auditor",
      name: "AUDITOR",
      description: "Read-only access to permitted operational and audit records.",
      isSystemRole: true,
      permissionIds: ["perm-case-read", "perm-audit"],
    },
    {
      id: "role-standard-user",
      name: "STANDARD_USER",
      description: "Access limited to self-service and explicitly related records.",
      isSystemRole: false,
      permissionIds: ["perm-case-read", "perm-doc-upload"],
    },
  ];

  const userRoleAssignments: UserRoleAssignment[] = [
    { userId: "u-ananya", roleId: "role-platform-admin", assignedAt: iso(525600) },
    { userId: "u-rohan", roleId: "role-org-admin", assignedAt: iso(350000) },
    { userId: "u-priya", roleId: "role-security-analyst", assignedAt: iso(300000) },
    { userId: "u-arjun", roleId: "role-case-manager", assignedAt: iso(280000) },
    { userId: "u-neha", roleId: "role-approval-manager", assignedAt: iso(260000) },
    { userId: "u-karan", roleId: "role-auditor", assignedAt: iso(240000) },
    { userId: "u-ishita", roleId: "role-standard-user", assignedAt: iso(220000) },
  ];

  const serviceStatuses: ServiceStatus[] = [
    {
      name: "Authentication",
      status: "operational",
      detail: "JWKS and Redis session layer available",
    },
    { name: "Organization", status: "operational", detail: "Tenant data available" },
    { name: "User & Team", status: "operational", detail: "Profiles and memberships available" },
    { name: "RBAC", status: "degraded", detail: "Permission cache active" },
    { name: "Document", status: "operational", detail: "Upload and version relay available" },
    { name: "Audit", status: "degraded", detail: "Audit retrieval authorization pending" },
  ];

  return {
    organizations,
    selectedOrganizationId: organizations[0]?.id ?? "",
    workflows: [wf1, wf2, wf3],
    cases,
    comments,
    auditEvents,
    documents,
    attachmentRelationships: [],
    notifications,
    users,
    teams,
    approvals,
    tasks,
    permissions,
    roles,
    userRoleAssignments,
    serviceStatuses,
    toast: null,
    busyAction: null,
  };
}

// ---------------------------------------------------------------------------
// Store API
// ---------------------------------------------------------------------------

interface StoreApi extends StoreShape {
  ready: boolean;
  resetDemo: () => void;
  selectOrganization: (id: string) => void;
  updateOrganizationStatus: (id: string, status: Organization["status"]) => void;
  notify: (title: string, description?: string, tone?: PrototypeToast["tone"]) => void;
  clearToast: () => void;
  simulateAction: <T>(operation: () => T, title: string, description?: string) => Promise<T>;
  createWorkflow: (
    input: Pick<Workflow, "name" | "description" | "status"> &
      Partial<
        Pick<
          Workflow,
          | "organizationId"
          | "createdBy"
          | "assignedUserId"
          | "assignedRoleIds"
          | "relatedUserIds"
          | "relatedRoleIds"
        >
      >,
  ) => Workflow;
  updateWorkflow: (id: string, patch: Partial<Workflow>) => void;
  deleteWorkflow: (id: string) => void;
  createCase: (
    input: Pick<CaseRecord, "title" | "summary" | "workflowId" | "priority" | "owner"> &
      Partial<
        Pick<
          CaseRecord,
          | "organizationId"
          | "createdBy"
          | "assignedUserId"
          | "assignedRoleId"
          | "assignedRoleIds"
          | "assignedTeamId"
          | "relatedUserIds"
          | "relatedRoleIds"
        >
      >,
  ) => CaseRecord;
  updateCase: (id: string, patch: Partial<CaseRecord>) => void;
  deleteCase: (id: string) => void;
  toggleNode: (caseId: string, nodeId: string) => void;
  addComment: (caseId: string, author: string, body: string, parentId?: string | null) => void;
  addAuditEvent: (
    caseId: string,
    actor: string,
    action: string,
    resourceType: AuditEvent["resourceType"],
    details: string,
  ) => void;
  addDocument: (
    caseId: string,
    filename: string,
    mimeType: string,
    sizeBytes: number,
    uploadedBy: string,
    fileId: string,
  ) => DocumentRecord;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  approveRequest: (id: string, notes: string) => void;
  rejectRequest: (id: string, notes: string) => void;
  createTask: (input: Omit<TaskRecord, "id" | "createdAt" | "completedAt">) => TaskRecord;
  updateTask: (id: string, patch: Partial<TaskRecord>) => void;
  deleteTask: (id: string) => void;
  completeTask: (id: string) => void;
  createRole: (input: Omit<RoleRecord, "id" | "isSystemRole">) => RoleRecord;
  updateRole: (id: string, patch: Partial<RoleRecord>) => void;
  deleteRole: (id: string) => void;
  assignRole: (userId: string, roleId: string) => void;
  revokeRole: (userId: string, roleId: string) => void;
  updateUserStatus: (id: string, status: User["status"]) => void;
  createUser: (input: Pick<User, "name" | "email" | "role" | "status" | "teamId">) => User;
  createOrganization: (input: Pick<Organization, "name" | "slug">) => Organization;
  createTeam: (name: string, description: string) => Team;
  updateTeam: (id: string, patch: Partial<Team>) => void;
  deleteTeam: (id: string) => void;
  addTeamMember: (teamId: string, userId: string) => void;
  removeTeamMember: (teamId: string, userId: string) => void;
  recordAuditEvent: (input: Omit<AuditEvent, "id" | "timestamp">) => AuditEvent;
  uploadDocument: (
    input: Omit<DocumentRecord, "id" | "createdAt" | "scanStatus">,
  ) => DocumentRecord;
  addAttachment: (
    fileId: string,
    entityType: AttachmentRelationship["entityType"],
    entityId: string,
    description?: string,
  ) => AttachmentRelationship;
  removeAttachment: (relationshipId: string) => void;
  deleteDocument: (documentId: string) => void;
}

const Ctx = createContext<StoreApi | null>(null);

export function ResolveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoreShape>({
    organizations: [],
    selectedOrganizationId: "",
    workflows: [],
    cases: [],
    comments: [],
    auditEvents: [],
    documents: [],
    attachmentRelationships: [],
    notifications: [],
    users: [],
    teams: [],
    approvals: [],
    tasks: [],
    permissions: [],
    roles: [],
    userRoleAssignments: [],
    serviceStatuses: [],
    toast: null,
    busyAction: null,
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoreShape>;
        setState({
          organizations: parsed.organizations ?? seed().organizations,
          selectedOrganizationId:
            parsed.selectedOrganizationId ??
            parsed.organizations?.[0]?.id ??
            seed().selectedOrganizationId,
          workflows: parsed.workflows ?? [],
          cases: parsed.cases ?? [],
          comments: parsed.comments ?? [],
          auditEvents: parsed.auditEvents ?? [],
          documents: parsed.documents ?? [],
          attachmentRelationships: parsed.attachmentRelationships ?? [],
          notifications: parsed.notifications ?? [],
          users: parsed.users ?? [],
          teams: parsed.teams ?? [],
          approvals: parsed.approvals ?? [],
          tasks: parsed.tasks ?? seed().tasks,
          permissions: parsed.permissions ?? seed().permissions,
          roles: parsed.roles ?? seed().roles,
          userRoleAssignments: parsed.userRoleAssignments ?? seed().userRoleAssignments,
          serviceStatuses: parsed.serviceStatuses ?? seed().serviceStatuses,
          toast: null,
          busyAction: null,
        });
      } else {
        setState(seed());
      }
    } catch {
      setState(seed());
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state, ready]);

  useEffect(() => {
    if (!ready) return;
    const missing = state.documents.filter((document) => !document.fileId);
    if (missing.length === 0) {
      const ap1 = state.approvals.find((approval) => approval.id === "ap-1");
      const d1 = state.documents.find((document) => document.id === "d-1");
      if (
        ap1 &&
        d1?.fileId &&
        !state.attachmentRelationships.some(
          (relationship) =>
            relationship.entityType === "approval" &&
            relationship.entityId === ap1.id &&
            relationship.fileId === d1.fileId,
        )
      ) {
        setState((s) => ({
          ...s,
          attachmentRelationships: [
            ...s.attachmentRelationships,
            {
              id: uid(),
              fileId: d1.fileId!,
              entityType: "approval",
              entityId: ap1.id,
              uploadedAt: d1.createdAt,
              uploadedBy: d1.uploadedBy,
              description: "Privileged access review evidence",
            },
          ],
        }));
      }
      return;
    }

    void (async () => {
      const additions: AttachmentRelationship[] = [];
      const replacements = new Map<string, string>();
      for (const document of missing) {
        const isPdf = document.mimeType === "application/pdf";
        const content = isPdf
          ? `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 66 >>\nstream\nBT /F1 12 Tf 72 720 Td (Resolve demonstration document) Tj ET\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`
          : `Resolve demonstration file\n\nName: ${document.filename}\nCase: ${document.caseId}\nUploaded by: ${document.uploadedBy}\n\nThis is a local demonstration attachment.`;
        const file = new File([content], document.filename, {
          type: document.mimeType,
          lastModified: new Date(document.createdAt).getTime(),
        });
        const record = await fileStorageService.saveFile(file);
        replacements.set(document.id, record.id);
        additions.push({
          id: uid(),
          fileId: record.id,
          entityType: "document",
          entityId: document.id,
          uploadedAt: document.createdAt,
          uploadedBy: document.uploadedBy,
        });
      }
      setState((s) => ({
        ...s,
        documents: s.documents.map((document) =>
          replacements.has(document.id)
            ? { ...document, fileId: replacements.get(document.id)! }
            : document,
        ),
        attachmentRelationships: [...s.attachmentRelationships, ...additions],
      }));
    })().catch((error) => {
      window.alert(
        error instanceof Error ? error.message : "Unable to create demonstration files.",
      );
    });
  }, [ready, state.documents, state.approvals, state.attachmentRelationships]);

  const resetDemo = useCallback(() => {
    setState(seed());
  }, []);

  const selectOrganization = useCallback((id: string) => {
    setState((s) => ({ ...s, selectedOrganizationId: id, toast: null }));
  }, []);

  const updateOrganizationStatus = useCallback((id: string, status: Organization["status"]) => {
    setState((s) => {
      const organization = s.organizations.find((item) => item.id === id);
      return {
        ...s,
        organizations: s.organizations.map((item) => (item.id === id ? { ...item, status } : item)),
        auditEvents: [
          {
            id: uid(),
            caseId: "",
            actor: "Ananya Sharma",
            action: status === "ACTIVE" ? "Organization reactivated" : "Organization suspended",
            resourceType: "organization",
            resourceId: id,
            details: `${organization?.name ?? "Organization"} status changed to ${status}.`,
            timestamp: new Date().toISOString(),
          },
          ...s.auditEvents,
        ],
      };
    });
  }, []);

  const notify = useCallback(
    (title: string, description?: string, tone: PrototypeToast["tone"] = "success") => {
      setState((s) => ({
        ...s,
        toast: { id: uid(), title, description: description ?? "", tone },
      }));
    },
    [],
  );

  const clearToast = useCallback(() => {
    setState((s) => ({ ...s, toast: null }));
  }, []);

  const simulateAction = useCallback(
    async <T,>(operation: () => T, title: string, description?: string) => {
      setState((s) => ({ ...s, busyAction: title }));
      await new Promise((resolve) => window.setTimeout(resolve, 550));
      const result = operation();
      setState((s) => ({
        ...s,
        busyAction: null,
        toast: { id: uid(), title, description: description ?? "", tone: "success" },
      }));
      return result;
    },
    [],
  );

  const createWorkflow: StoreApi["createWorkflow"] = useCallback((input) => {
    const wf: Workflow = { id: uid(), ...input, stages: [], createdAt: new Date().toISOString() };
    setState((s) => ({
      ...s,
      workflows: [wf, ...s.workflows],
      auditEvents: [
        {
          id: uid(),
          caseId: "",
          actor: "Ananya Sharma",
          action: "Workflow created",
          resourceType: "stage",
          resourceId: wf.id,
          details: `${wf.name} was created.`,
          timestamp: new Date().toISOString(),
        },
        ...s.auditEvents,
      ],
    }));
    return wf;
  }, []);

  const updateWorkflow: StoreApi["updateWorkflow"] = useCallback((id, patch) => {
    setState((s) => ({
      ...s,
      workflows: s.workflows.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  }, []);

  const deleteWorkflow: StoreApi["deleteWorkflow"] = useCallback((id) => {
    setState((s) => {
      const deletedWorkflow = s.workflows.find((workflow) => workflow.id === id);
      const workflowNodeIds = new Set(
        deletedWorkflow?.stages.flatMap((stage) => stage.nodes.map((node) => node.id)) ?? [],
      );
      return {
        ...s,
        workflows: s.workflows.filter((workflow) => workflow.id !== id),
        attachmentRelationships: s.attachmentRelationships.filter(
          (relationship) =>
            !(
              relationship.entityType === "workflow_task" &&
              workflowNodeIds.has(relationship.entityId)
            ) && !(relationship.entityType === "workflow" && relationship.entityId === id),
        ),
      };
    });
  }, []);

  const createCase: StoreApi["createCase"] = useCallback((input) => {
    const rec: CaseRecord = {
      id: uid(),
      ref: `CASE-${Date.now().toString().slice(-6)}`,
      stageIndex: 0,
      status: "open",
      completed: [],
      createdAt: new Date().toISOString(),
      ...input,
    };
    setState((s) => ({
      ...s,
      cases: [rec, ...s.cases],
      auditEvents: [
        {
          id: uid(),
          caseId: rec.id,
          actor: "Ananya Sharma",
          action: "Case created",
          resourceType: "case",
          resourceId: rec.id,
          details: `${rec.ref} · ${rec.title}`,
          timestamp: new Date().toISOString(),
        },
        ...s.auditEvents,
      ],
    }));
    return rec;
  }, []);

  const updateCase: StoreApi["updateCase"] = useCallback((id, patch) => {
    setState((s) => {
      const current = s.cases.find((item) => item.id === id);
      if (!current) return s;
      const action =
        patch.status && patch.status !== current.status
          ? "Case status changed"
          : patch.owner && patch.owner !== current.owner
            ? "Case reassigned"
            : "Case updated";
      const details =
        patch.status && patch.status !== current.status
          ? `${current.status} → ${patch.status}`
          : patch.owner && patch.owner !== current.owner
            ? `Owner changed to ${patch.owner}`
            : "Case fields were updated";
      return {
        ...s,
        cases: s.cases.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        auditEvents: [
          {
            id: uid(),
            caseId: id,
            actor: "Ananya Sharma",
            action,
            resourceType: "case",
            resourceId: id,
            details,
            timestamp: new Date().toISOString(),
          },
          ...s.auditEvents,
        ],
      };
    });
  }, []);

  const deleteCase: StoreApi["deleteCase"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      cases: s.cases.filter((c) => c.id !== id),
      tasks: s.tasks.filter((task) => task.caseId !== id),
      documents: s.documents.filter((document) => document.caseId !== id),
      attachmentRelationships: s.attachmentRelationships.filter(
        (relationship) =>
          !(relationship.entityType === "case" && relationship.entityId === id) &&
          !(
            relationship.entityType === "document" &&
            s.documents.find((document) => document.id === relationship.entityId)?.caseId === id
          ) &&
          !(
            relationship.entityType === "case_task" &&
            s.tasks.some((task) => task.caseId === id && task.id === relationship.entityId)
          ),
      ),
    }));
  }, []);

  const toggleNode: StoreApi["toggleNode"] = useCallback((caseId, nodeId) => {
    setState((s) => ({
      ...s,
      cases: s.cases.map((c) =>
        c.id === caseId
          ? {
              ...c,
              completed: c.completed.includes(nodeId)
                ? c.completed.filter((n) => n !== nodeId)
                : [...c.completed, nodeId],
            }
          : c,
      ),
    }));
  }, []);

  const addComment: StoreApi["addComment"] = useCallback(
    (caseId, author, body, parentId = null) => {
      const c: Comment = {
        id: uid(),
        caseId,
        author,
        body,
        parentId,
        createdAt: new Date().toISOString(),
        isEdited: false,
      };
      setState((s) => ({ ...s, comments: [...s.comments, c] }));
    },
    [],
  );

  const addAuditEvent: StoreApi["addAuditEvent"] = useCallback(
    (caseId, actor, action, resourceType, details) => {
      const ae: AuditEvent = {
        id: uid(),
        caseId,
        actor,
        action,
        resourceType,
        resourceId: caseId,
        details,
        timestamp: new Date().toISOString(),
      };
      setState((s) => ({ ...s, auditEvents: [...s.auditEvents, ae] }));
    },
    [],
  );

  const addDocument: StoreApi["addDocument"] = useCallback(
    (caseId, filename, mimeType, sizeBytes, uploadedBy, fileId) => {
      const d: DocumentRecord = {
        id: uid(),
        caseId,
        filename,
        mimeType,
        sizeBytes,
        uploadedBy,
        fileId,
        createdAt: new Date().toISOString(),
        scanStatus: "pending",
      };
      const relationship: AttachmentRelationship = {
        id: uid(),
        fileId,
        entityType: "document",
        entityId: d.id,
        uploadedAt: d.createdAt,
        uploadedBy,
      };
      setState((s) => ({
        ...s,
        documents: [...s.documents, d],
        attachmentRelationships: [...s.attachmentRelationships, relationship],
      }));
      return d;
    },
    [],
  );

  const markNotificationRead: StoreApi["markNotificationRead"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead: StoreApi["markAllNotificationsRead"] = useCallback(() => {
    setState((s) => ({
      ...s,
      notifications: s.notifications.map((n) => ({ ...n, isRead: true })),
    }));
  }, []);

  const approveRequest: StoreApi["approveRequest"] = useCallback((id, notes) => {
    setState((s) => ({
      ...s,
      approvals: s.approvals.map((a) =>
        a.id === id
          ? { ...a, status: "approved", decisionNotes: notes, decidedAt: new Date().toISOString() }
          : a,
      ),
    }));
  }, []);

  const rejectRequest: StoreApi["rejectRequest"] = useCallback((id, notes) => {
    setState((s) => ({
      ...s,
      approvals: s.approvals.map((a) =>
        a.id === id
          ? { ...a, status: "rejected", decisionNotes: notes, decidedAt: new Date().toISOString() }
          : a,
      ),
    }));
  }, []);

  const createTask: StoreApi["createTask"] = useCallback((input) => {
    const task: TaskRecord = {
      id: uid(),
      createdAt: new Date().toISOString(),
      completedAt: null,
      ...input,
    };
    setState((s) => ({ ...s, tasks: [task, ...s.tasks] }));
    return task;
  }, []);

  const updateTask: StoreApi["updateTask"] = useCallback((id, patch) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((task) => (task.id === id ? { ...task, ...patch } : task)),
    }));
  }, []);

  const deleteTask: StoreApi["deleteTask"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.filter((task) => task.id !== id),
      attachmentRelationships: s.attachmentRelationships.filter(
        (relationship) =>
          !(relationship.entityType === "case_task" && relationship.entityId === id),
      ),
    }));
  }, []);

  const completeTask: StoreApi["completeTask"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((task) =>
        task.id === id
          ? { ...task, status: "completed", completedAt: new Date().toISOString() }
          : task,
      ),
    }));
  }, []);

  const createRole: StoreApi["createRole"] = useCallback((input) => {
    const role: RoleRecord = { id: uid(), isSystemRole: false, ...input };
    setState((s) => ({ ...s, roles: [role, ...s.roles] }));
    return role;
  }, []);

  const updateRole: StoreApi["updateRole"] = useCallback((id, patch) => {
    setState((s) => ({
      ...s,
      roles: s.roles.map((role) =>
        role.id === id && !role.isSystemRole ? { ...role, ...patch } : role,
      ),
    }));
  }, []);

  const deleteRole: StoreApi["deleteRole"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      roles: s.roles.filter((role) => role.id !== id || role.isSystemRole),
      userRoleAssignments: s.userRoleAssignments.filter((assignment) => assignment.roleId !== id),
    }));
  }, []);

  const assignRole: StoreApi["assignRole"] = useCallback((userId, roleId) => {
    setState((s) => {
      if (
        s.userRoleAssignments.some(
          (assignment) => assignment.userId === userId && assignment.roleId === roleId,
        )
      )
        return s;
      const role = s.roles.find((item) => item.id === roleId);
      const user = s.users.find((item) => item.id === userId);
      return {
        ...s,
        userRoleAssignments: [
          ...s.userRoleAssignments,
          { userId, roleId, assignedAt: new Date().toISOString() },
        ],
        auditEvents: [
          {
            id: uid(),
            caseId: "",
            actor: "Ananya Sharma",
            action: "Role assigned",
            resourceType: "role",
            resourceId: roleId,
            details: `${role?.name ?? "Role"} assigned to ${user?.name ?? "user"}.`,
            timestamp: new Date().toISOString(),
          },
          ...s.auditEvents,
        ],
      };
    });
  }, []);

  const revokeRole: StoreApi["revokeRole"] = useCallback((userId, roleId) => {
    setState((s) => ({
      ...s,
      userRoleAssignments: s.userRoleAssignments.filter(
        (assignment) => !(assignment.userId === userId && assignment.roleId === roleId),
      ),
    }));
  }, []);

  const updateUserStatus: StoreApi["updateUserStatus"] = useCallback((id, status) => {
    setState((s) => ({
      ...s,
      users: s.users.map((user) => (user.id === id ? { ...user, status } : user)),
    }));
  }, []);

  const createUser: StoreApi["createUser"] = useCallback((input) => {
    const user: User = { id: uid(), ...input };
    setState((s) => ({
      ...s,
      users: [user, ...s.users],
      auditEvents: [
        {
          id: uid(),
          caseId: "",
          actor: "Ananya Sharma",
          action: "User provisioned",
          resourceType: "user",
          resourceId: user.id,
          details: `${user.name} was created and set to ${user.status}.`,
          timestamp: new Date().toISOString(),
        },
        ...s.auditEvents,
      ],
    }));
    return user;
  }, []);

  const createOrganization: StoreApi["createOrganization"] = useCallback((input) => {
    const organization: Organization = {
      id: uid(),
      ...input,
      status: "ACTIVE",
      createdAt: new Date().toISOString(),
    };
    setState((s) => ({
      ...s,
      organizations: [organization, ...s.organizations],
      selectedOrganizationId: organization.id,
      auditEvents: [
        {
          id: uid(),
          caseId: "",
          actor: "Ananya Sharma",
          action: "Organization created",
          resourceType: "organization",
          resourceId: organization.id,
          details: `${organization.name} (${organization.slug}) was provisioned.`,
          timestamp: new Date().toISOString(),
        },
        ...s.auditEvents,
      ],
    }));
    return organization;
  }, []);

  const recordAuditEvent: StoreApi["recordAuditEvent"] = useCallback((input) => {
    const event: AuditEvent = { id: uid(), timestamp: new Date().toISOString(), ...input };
    setState((s) => ({ ...s, auditEvents: [event, ...s.auditEvents] }));
    return event;
  }, []);

  const uploadDocument: StoreApi["uploadDocument"] = useCallback((input) => {
    const document: DocumentRecord = {
      id: uid(),
      createdAt: new Date().toISOString(),
      scanStatus: "pending",
      ...input,
    };
    setState((s) => ({
      ...s,
      documents: [document, ...s.documents],
      attachmentRelationships: document.fileId
        ? [
            ...s.attachmentRelationships,
            {
              id: uid(),
              fileId: document.fileId,
              entityType: "document" as const,
              entityId: document.id,
              uploadedAt: document.createdAt,
              uploadedBy: document.uploadedBy,
            },
          ]
        : s.attachmentRelationships,
    }));
    return document;
  }, []);

  const addAttachment: StoreApi["addAttachment"] = useCallback(
    (fileId, entityType, entityId, description) => {
      const relationship: AttachmentRelationship = {
        id: uid(),
        fileId,
        entityType,
        entityId,
        uploadedAt: new Date().toISOString(),
        uploadedBy: "Ananya Sharma",
        ...(description ? { description } : {}),
      };
      setState((s) => ({
        ...s,
        attachmentRelationships: [...s.attachmentRelationships, relationship],
      }));
      return relationship;
    },
    [],
  );

  const removeAttachment: StoreApi["removeAttachment"] = useCallback(async (relationshipId) => {
    let removedFileId: string | undefined;
    setState((s) => {
      const relationship = s.attachmentRelationships.find((item) => item.id === relationshipId);
      removedFileId = relationship?.fileId;
      return {
        ...s,
        attachmentRelationships: s.attachmentRelationships.filter(
          (item) => item.id !== relationshipId,
        ),
      };
    });
    if (removedFileId) {
      // State updates are queued; read the next relationship set asynchronously.
      await Promise.resolve();
      setState((s) => {
        void fileStorageService
          .deleteFileIfOrphaned(removedFileId!, s.attachmentRelationships)
          .catch(() => undefined);
        return s;
      });
    }
  }, []);

  const deleteDocument: StoreApi["deleteDocument"] = useCallback(async (documentId) => {
    let removedFileId: string | undefined;
    setState((s) => {
      const document = s.documents.find((item) => item.id === documentId);
      removedFileId = document?.fileId;
      const remainingRelationships = s.attachmentRelationships.filter(
        (relationship) =>
          !(relationship.entityType === "document" && relationship.entityId === documentId),
      );
      void (async () => {
        await Promise.resolve();
        if (removedFileId) {
          await fileStorageService
            .deleteFileIfOrphaned(removedFileId, remainingRelationships)
            .catch(() => undefined);
        }
      })();
      return {
        ...s,
        documents: s.documents.filter((item) => item.id !== documentId),
        attachmentRelationships: remainingRelationships,
      };
    });
  }, []);

  const createTeam: StoreApi["createTeam"] = useCallback((name, description) => {
    const team: Team = { id: uid(), name, description };
    setState((s) => ({ ...s, teams: [team, ...s.teams] }));
    return team;
  }, []);

  const updateTeam: StoreApi["updateTeam"] = useCallback((id, patch) => {
    setState((s) => ({
      ...s,
      teams: s.teams.map((team) => (team.id === id ? { ...team, ...patch } : team)),
    }));
  }, []);

  const deleteTeam: StoreApi["deleteTeam"] = useCallback((id) => {
    setState((s) => ({
      ...s,
      teams: s.teams.filter((team) => team.id !== id),
      users: s.users.map((user) => (user.teamId === id ? { ...user, teamId: null } : user)),
      tasks: s.tasks.map((task) =>
        task.assigneeTeamId === id ? { ...task, assigneeTeamId: null } : task,
      ),
    }));
  }, []);

  const addTeamMember: StoreApi["addTeamMember"] = useCallback((teamId, userId) => {
    setState((s) => {
      const team = s.teams.find((item) => item.id === teamId);
      const user = s.users.find((item) => item.id === userId);
      return {
        ...s,
        users: s.users.map((item) => (item.id === userId ? { ...item, teamId } : item)),
        auditEvents: [
          {
            id: uid(),
            caseId: "",
            actor: "Ananya Sharma",
            action: "Team membership changed",
            resourceType: "team",
            resourceId: teamId,
            details: `${user?.name ?? "User"} added to ${team?.name ?? "team"}.`,
            timestamp: new Date().toISOString(),
          },
          ...s.auditEvents,
        ],
      };
    });
  }, []);

  const removeTeamMember: StoreApi["removeTeamMember"] = useCallback((teamId, userId) => {
    setState((s) => ({
      ...s,
      users: s.users.map((user) =>
        user.id === userId && user.teamId === teamId ? { ...user, teamId: null } : user,
      ),
    }));
  }, []);

  const value = useMemo<StoreApi>(
    () => ({
      ...state,
      ready,
      resetDemo,
      selectOrganization,
      updateOrganizationStatus,
      notify,
      clearToast,
      simulateAction,
      createWorkflow,
      updateWorkflow,
      deleteWorkflow,
      createCase,
      updateCase,
      deleteCase,
      toggleNode,
      addComment,
      addAuditEvent,
      addDocument,
      markNotificationRead,
      markAllNotificationsRead,
      approveRequest,
      rejectRequest,
      createTask,
      updateTask,
      deleteTask,
      completeTask,
      createRole,
      updateRole,
      deleteRole,
      assignRole,
      revokeRole,
      updateUserStatus,
      createUser,
      createOrganization,
      recordAuditEvent,
      uploadDocument,
      addAttachment,
      removeAttachment,
      deleteDocument,
      createTeam,
      updateTeam,
      deleteTeam,
      addTeamMember,
      removeTeamMember,
    }),
    [
      state,
      ready,
      resetDemo,
      selectOrganization,
      updateOrganizationStatus,
      notify,
      clearToast,
      simulateAction,
      createWorkflow,
      updateWorkflow,
      deleteWorkflow,
      createCase,
      updateCase,
      deleteCase,
      toggleNode,
      addComment,
      addAuditEvent,
      addDocument,
      markNotificationRead,
      markAllNotificationsRead,
      approveRequest,
      rejectRequest,
      createTask,
      updateTask,
      deleteTask,
      completeTask,
      createRole,
      updateRole,
      deleteRole,
      assignRole,
      revokeRole,
      updateUserStatus,
      createUser,
      createOrganization,
      recordAuditEvent,
      uploadDocument,
      addAttachment,
      removeAttachment,
      deleteDocument,
      createTeam,
      updateTeam,
      deleteTeam,
      addTeamMember,
      removeTeamMember,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useResolve() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useResolve must be used inside ResolveProvider");
  return ctx;
}

export const statusLabel: Record<CaseStatus, string> = {
  open: "OPEN",
  in_review: "IN REVIEW",
  blocked: "BLOCKED",
  resolved: "RESOLVED",
};

export function countNodes(wf: Workflow | undefined) {
  if (!wf) return { tasks: 0, gates: 0 };
  let tasks = 0;
  let gates = 0;
  for (const st of wf.stages) {
    for (const n of st.nodes) {
      if (n.kind === "approval") gates++;
      else tasks++;
    }
  }
  return { tasks, gates };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(iso).toLocaleDateString();
}
