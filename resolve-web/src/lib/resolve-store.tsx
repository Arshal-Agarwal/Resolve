import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AttachmentRelationship } from "@/types/file.types";
import { archiveDocument, unlinkDocumentAssociation } from "@/services/documentsApi";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, getAllPages, getPage, newIdempotencyKey } from "@/services/backendApi";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NodeKind = "task" | "approval";

export interface WorkflowNode {
  id: string;
  kind: NodeKind;
  title: string;
  parentId: string | null;
  config?: Record<string, unknown>;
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
  ownerUserId?: string | null;
  assignedRoleId?: string;
  assignedRoleIds?: string[];
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  relatedUserIds?: string[];
  relatedRoleIds?: string[];
  assignedUserId?: string;
  assignedTeamId?: string;
  createdBy?: string;
  workflowId: string;
  workflowInstanceId?: string;
  workflowProvisioningState?: "NOT_REQUIRED" | "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  currentStageId?: string;
  stageIndex: number;
  status: CaseStatus;
  lifecycleState?: string;
  priority: "low" | "medium" | "high";
  owner: string;
  completed: string[];
  stageConviction?: string;
  createdAt: string;
  version?: number;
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
  organizationId?: string;
  status?: "active" | "disabled";
  memberIds?: string[];
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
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
  templateNodeId?: string;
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
  status: "pending" | "approved" | "rejected" | "expired" | "changes_requested";
  reason: string;
  requestSubmissions?: {
    id: string;
    requesterUserId: string;
    requestText: string;
    createdAt: string;
  }[];
  feedback?: {
    id: string;
    reviewerUserId: string;
    feedbackText: string;
    createdAt: string;
  }[];
  decisionNotes: string | null;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
}

export type TaskStatus = "pending" | "in_progress" | "completed" | "cancelled";

export interface TaskRecord {
  id: string;
  caseId: string;
  templateNodeId?: string;
  workflowInstanceId?: string;
  stageId?: string;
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
  dependsOnTaskIds?: string[];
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
  users: User[];
  approvalApprovers: Array<{ id: string; name: string }>;
  teams: Team[];
  approvals: ApprovalRequest[];
  tasks: TaskRecord[];
  permissions: Permission[];
  roles: RoleRecord[];
  userRoleAssignments: UserRoleAssignment[];
  toast: PrototypeToast | null;
  busyAction: string | null;
}

interface BackendEntity {
  [key: string]: unknown;
  action?: unknown;
  actorId?: unknown;
  approverId?: unknown;
  approverType?: unknown;
  assignedAt?: unknown;
  assignedRoleIds?: unknown;
  assignedTeamId?: unknown;
  assignedUserId?: unknown;
  assigneeTeamId?: unknown;
  assigneeUserId?: unknown;
  associations?: unknown;
  authorId?: unknown;
  authorName?: unknown;
  body?: unknown;
  caseId?: unknown;
  code?: unknown;
  completedAt?: unknown;
  config?: unknown;
  createdAt?: unknown;
  createdBy?: unknown;
  currentStage?: unknown;
  decidedAt?: unknown;
  decisionNote?: unknown;
  dependsOnTaskIds?: unknown;
  description?: unknown;
  details?: unknown;
  dueDate?: unknown;
  email?: unknown;
  expiresAt?: unknown;
  filename?: unknown;
  fullName?: unknown;
  id?: unknown;
  isEdited?: unknown;
  isSystemRole?: unknown;
  kind?: unknown;
  lifecycleState?: unknown;
  mimeType?: unknown;
  name?: unknown;
  nodes?: unknown;
  order?: unknown;
  organizationId?: unknown;
  owner?: unknown;
  ownerUserId?: unknown;
  parentId?: unknown;
  permissionIds?: unknown;
  priority?: unknown;
  reason?: unknown;
  feedback?: unknown;
  feedbackText?: unknown;
  ref?: unknown;
  relatedRoleIds?: unknown;
  relatedUserIds?: unknown;
  requestedBy?: unknown;
  reviewerUserId?: unknown;
  requestSubmissions?: unknown;
  requesterUserId?: unknown;
  requestText?: unknown;
  requiredForStage?: unknown;
  resourceId?: unknown;
  resourceType?: unknown;
  roleId?: unknown;
  scanStatus?: unknown;
  sizeBytes?: unknown;
  slug?: unknown;
  stages?: unknown;
  status?: unknown;
  summary?: unknown;
  teamId?: unknown;
  templateNodeId?: unknown;
  timestamp?: unknown;
  title?: unknown;
  uploadedBy?: unknown;
  version?: unknown;
  workflowId?: unknown;
  workflowInstanceId?: unknown;
  stageId?: unknown;
}

function mapWorkflowEntity(item: BackendEntity, organizationId?: string): Workflow {
  const stages = Array.isArray(item.stages) ? (item.stages as BackendEntity[]) : [];
  return {
    id: String(item.id),
    name: String(item.name || ""),
    description: String(item.description || ""),
    ...(organizationId ? { organizationId } : {}),
    ...(typeof item.createdBy === "string" ? { createdBy: item.createdBy } : {}),
    status: item.status === "active" || item.status === "archived" ? item.status : "draft",
    createdAt: String(item.createdAt || ""),
    stages: stages.map((stage) => ({
      id: String(stage.id),
      name: String(stage.name || ""),
      description: String(stage.description || ""),
      nodes: (Array.isArray(stage.nodes) ? (stage.nodes as BackendEntity[]) : []).map((node) => ({
        id: String(node.id),
        kind: node.kind === "approval" ? "approval" : "task",
        title: String(node.title || ""),
        parentId: typeof node.parentId === "string" ? node.parentId : null,
        ...(node.config && typeof node.config === "object"
          ? { config: node.config as Record<string, unknown> }
          : {}),
      })),
    })),
  };
}

export function getWorkflowStageIndex(
  workflow: Workflow | undefined,
  currentStage: Pick<BackendEntity, "id" | "order">,
): number {
  const stageId = typeof currentStage.id === "string" ? currentStage.id : "";
  const stageIndex = workflow?.stages.findIndex((stage) => stage.id === stageId) ?? -1;
  if (stageIndex >= 0) return stageIndex;

  const order = Number(currentStage.order);
  return Number.isInteger(order) && order >= 0 ? order : 0;
}

function mapTaskEntity(
  item: BackendEntity,
  caseId: string,
  organizationId: string,
  users: User[],
  teams: Team[],
  currentUser: { id: string; name: string },
): TaskRecord {
  const assigneeUserId = typeof item.assigneeUserId === "string" ? item.assigneeUserId : null;
  const assigneeTeamId = typeof item.assigneeTeamId === "string" ? item.assigneeTeamId : null;
  return {
    id: String(item.id),
    caseId,
    ...(typeof item.templateNodeId === "string" ? { templateNodeId: item.templateNodeId } : {}),
    ...(typeof item.workflowInstanceId === "string"
      ? { workflowInstanceId: item.workflowInstanceId }
      : {}),
    ...(typeof item.stageId === "string" ? { stageId: item.stageId } : {}),
    organizationId,
    ...(assigneeUserId ? { assigneeUserId } : {}),
    ...(typeof item.createdBy === "string" ? { createdBy: item.createdBy } : {}),
    title: String(item.title),
    description: String(item.description || ""),
    status: item.status as TaskRecord["status"],
    priority: item.priority as TaskRecord["priority"],
    assignee:
      users.find((user) => user.id === assigneeUserId)?.name ||
      teams.find((team) => team.id === assigneeTeamId)?.name ||
      (assigneeUserId === currentUser.id ? currentUser.name : ""),
    assigneeTeamId,
    dueDate: typeof item.dueDate === "string" ? item.dueDate : null,
    requiredForStage: Boolean(item.requiredForStage),
    dependsOnTaskIds: Array.isArray(item.dependsOnTaskIds) ? item.dependsOnTaskIds.map(String) : [],
    dependsOnTaskId: Array.isArray(item.dependsOnTaskIds)
      ? String(item.dependsOnTaskIds[0] || "") || null
      : null,
    completedAt: typeof item.completedAt === "string" ? item.completedAt : null,
    createdAt: String(item.createdAt || ""),
  };
}

export async function persistWorkflowStages(
  workflowId: string,
  currentStages: WorkflowStage[],
  desiredStages: WorkflowStage[],
  accessToken: string,
): Promise<Record<string, string>> {
  const workflowPath = `/api/v1/workflows/${encodeURIComponent(workflowId)}`;
  const stageIdMap = new Map<string, string>();
  const persistedNodeIds: Record<string, string> = {};
  const knownStageIds = new Set(currentStages.map((stage) => stage.id));

  for (const stage of desiredStages) {
    if (knownStageIds.has(stage.id)) {
      stageIdMap.set(stage.id, stage.id);
      const current = currentStages.find((item) => item.id === stage.id)!;
      if (current.name !== stage.name || current.description !== stage.description) {
        await apiRequest(
          "workflows",
          `${workflowPath}/stages/${encodeURIComponent(stage.id)}`,
          accessToken,
          {
            method: "PATCH",
            body: { name: stage.name, description: stage.description },
          },
        );
      }
      continue;
    }

    const response = await apiRequest<BackendEntity>(
      "workflows",
      `${workflowPath}/stages`,
      accessToken,
      {
        method: "POST",
        body: { name: stage.name, description: stage.description },
      },
    );
    const stages = Array.isArray(response.stages) ? (response.stages as BackendEntity[]) : [];
    const stageId = stages.find((item) => !knownStageIds.has(String(item.id)))?.id;
    if (typeof stageId !== "string") {
      throw new Error("Workflow service did not return the created stage identifier.");
    }
    stageIdMap.set(stage.id, stageId);
    knownStageIds.add(stageId);
  }

  for (const stage of desiredStages) {
    const stageId = stageIdMap.get(stage.id);
    if (!stageId) throw new Error("A workflow stage could not be resolved after creation.");
    const currentStage = currentStages.find((item) => item.id === stageId);
    const currentNodes = currentStage?.nodes ?? [];
    const desiredIds = new Set(stage.nodes.map((node) => node.id));
    const nodeIdMap = new Map<string, string>(
      currentNodes.filter((node) => desiredIds.has(node.id)).map((node) => [node.id, node.id]),
    );
    const pending = stage.nodes.filter((node) => !nodeIdMap.has(node.id));
    const knownNodeIds = new Set(currentNodes.map((node) => node.id));

    while (pending.length > 0) {
      let inserted = 0;
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        const node = pending[index]!;
        const parentId = node.parentId === null ? null : nodeIdMap.get(node.parentId);
        if (node.parentId !== null && !parentId) continue;

        const response = await apiRequest<BackendEntity>(
          "workflows",
          `${workflowPath}/stages/${encodeURIComponent(stageId)}/nodes`,
          accessToken,
          {
            method: "POST",
            body: {
              kind: node.kind,
              title: node.title,
              parentId,
              ...(node.config ? { config: node.config } : {}),
            },
          },
        );
        const returnedStages = Array.isArray(response.stages)
          ? (response.stages as BackendEntity[])
          : [];
        const returnedStage = returnedStages.find((item) => item.id === stageId);
        const returnedNodes =
          returnedStage && Array.isArray(returnedStage.nodes)
            ? (returnedStage.nodes as BackendEntity[])
            : [];
        const createdNodeId = returnedNodes.find((item) => !knownNodeIds.has(String(item.id)))?.id;
        if (typeof createdNodeId !== "string") {
          throw new Error("Workflow service did not return the created node identifier.");
        }
        nodeIdMap.set(node.id, createdNodeId);
        knownNodeIds.add(createdNodeId);
        pending.splice(index, 1);
        inserted += 1;
      }
      if (inserted === 0) {
        throw new Error("The requested node hierarchy contains an unresolved or cyclic parent.");
      }
    }

    for (const node of stage.nodes) {
      const persistedNodeId = nodeIdMap.get(node.id);
      if (!persistedNodeId) throw new Error("A workflow node could not be resolved after saving.");
      persistedNodeIds[`${stage.id}:${node.id}`] = persistedNodeId;
      const existing = currentNodes.find((item) => item.id === node.id);
      if (!existing) continue;
      if (existing.kind !== node.kind) {
        throw new Error("A node's type cannot be changed; delete and recreate the node instead.");
      }
      const parentId = node.parentId === null ? null : nodeIdMap.get(node.parentId);
      if (node.parentId !== null && !parentId) {
        throw new Error("A node parent could not be resolved.");
      }
      const config = node.config ?? existing.config ?? {};
      if (
        existing.title !== node.title ||
        existing.parentId !== parentId ||
        JSON.stringify(existing.config ?? {}) !== JSON.stringify(config)
      ) {
        await apiRequest(
          "workflows",
          `${workflowPath}/stages/${encodeURIComponent(stageId)}/nodes/${encodeURIComponent(existing.id)}`,
          accessToken,
          { method: "PATCH", body: { title: node.title, parentId, config } },
        );
      }
    }

    const removed = new Set(
      currentNodes.filter((node) => !desiredIds.has(node.id)).map((node) => node.id),
    );
    const removedRoots = currentNodes.filter(
      (node) => removed.has(node.id) && (!node.parentId || !removed.has(node.parentId)),
    );
    for (const node of removedRoots) {
      await apiRequest(
        "workflows",
        `${workflowPath}/stages/${encodeURIComponent(stageId)}/nodes/${encodeURIComponent(node.id)}`,
        accessToken,
        { method: "DELETE" },
      );
    }

    const orderedNodeIds = stage.nodes.map((node) => nodeIdMap.get(node.id)!);
    if (orderedNodeIds.length > 0) {
      await apiRequest(
        "workflows",
        `${workflowPath}/stages/${encodeURIComponent(stageId)}/nodes/order`,
        accessToken,
        { method: "PUT", body: { ids: orderedNodeIds } },
      );
    }
  }

  const desiredStageIds = desiredStages.map((stage) => stageIdMap.get(stage.id)!);
  const removedStages = currentStages.filter((stage) => !desiredStageIds.includes(stage.id));
  for (const stage of removedStages) {
    await apiRequest(
      "workflows",
      `${workflowPath}/stages/${encodeURIComponent(stage.id)}`,
      accessToken,
      { method: "DELETE" },
    );
  }
  if (desiredStageIds.length > 0) {
    await apiRequest("workflows", `${workflowPath}/stages/order`, accessToken, {
      method: "PUT",
      body: { ids: desiredStageIds },
    });
  }
  return persistedNodeIds;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------------------------------------------------------------------
// Store API
// ---------------------------------------------------------------------------

interface StoreApi extends StoreShape {
  ready: boolean;
  loadErrors: string[];
  clearLoadErrors: () => void;
  reload: () => Promise<void>;
  updateOrganizationStatus: (id: string, status: Organization["status"]) => Promise<void>;
  updateOrganization: (id: string, patch: Pick<Organization, "name" | "slug">) => Promise<void>;
  notify: (title: string, description?: string, tone?: PrototypeToast["tone"]) => void;
  clearToast: (toastId?: string) => void;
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
  ) => Promise<Workflow>;
  updateWorkflow: (
    id: string,
    patch: Partial<Workflow>,
  ) => Promise<Record<string, string> | undefined>;
  deleteWorkflow: (id: string) => Promise<void>;
  createCase: (
    input: Pick<CaseRecord, "title" | "summary" | "workflowId" | "priority" | "owner"> &
      Partial<
        Pick<
          CaseRecord,
          | "organizationId"
          | "createdBy"
          | "ownerUserId"
          | "assignedUserId"
          | "assignedUserIds"
          | "assignedRoleId"
          | "assignedRoleIds"
          | "assignedTeamId"
          | "assignedTeamIds"
          | "relatedUserIds"
          | "relatedRoleIds"
        >
      > & {
        idempotencyKey?: string;
      },
  ) => Promise<CaseRecord>;
  updateCase: (
    id: string,
    patch: Partial<CaseRecord> & {
      stageConviction?: string;
      stageIdempotencyKey?: string;
    },
  ) => Promise<void>;
  deleteCase: (id: string) => Promise<void>;
  toggleNode: (caseId: string, nodeId: string) => Promise<void>;
  addComment: (
    caseId: string,
    author: string,
    body: string,
    parentId?: string | null,
  ) => Promise<void>;
  approveRequest: (id: string, notes: string) => Promise<void>;
  requestApprovalChanges: (id: string, feedback: string) => Promise<void>;
  createApproval: (input: {
    caseId: string;
    workflowInstanceId: string;
    stageId: string;
    title: string;
    approver: { type: "user" | "role"; id: string };
    reason: string;
    expiresAt: string | null;
  }) => Promise<void>;
  submitApprovalRequest: (approvalId: string, requestText: string) => Promise<void>;
  createTask: (
    input: Omit<TaskRecord, "id" | "createdAt" | "completedAt" | "dependsOnTaskId"> & {
      dependsOnTaskIds?: string[];
      dependsOnTaskId?: string | null;
    },
  ) => Promise<TaskRecord>;
  updateTask: (id: string, patch: Partial<TaskRecord>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  completeTask: (id: string) => Promise<void>;
  createRole: (input: Omit<RoleRecord, "id" | "isSystemRole">) => Promise<RoleRecord>;
  updateRole: (id: string, patch: Partial<RoleRecord>) => Promise<void>;
  deleteRole: (id: string) => Promise<void>;
  assignRole: (userId: string, roleId: string) => Promise<void>;
  revokeRole: (userId: string, roleId: string) => Promise<void>;
  updateUserStatus: (id: string, status: User["status"]) => Promise<void>;
  updateUser: (id: string, patch: Pick<User, "name" | "email">) => Promise<void>;
  createUser: (input: {
    name: string;
    email: string;
    roleId: string;
    status: User["status"];
    teamId: string | null;
    idempotencyKey: string;
  }) => Promise<User>;
  createOrganization: (
    input: Pick<Organization, "name" | "slug"> & {
      initialAdministratorEmail: string;
      idempotencyKey: string;
    },
  ) => Promise<Organization>;
  createTeam: (name: string, description: string, idempotencyKey: string) => Promise<Team>;
  updateTeam: (id: string, patch: Partial<Team>) => Promise<void>;
  deleteTeam: (id: string) => Promise<void>;
  addTeamMember: (teamId: string, userId: string) => Promise<void>;
  removeTeamMember: (teamId: string, userId: string) => Promise<void>;
  removeAttachment: (relationshipId: string) => Promise<void>;
  deleteDocument: (documentId: string) => Promise<void>;
}

const Ctx = createContext<StoreApi | null>(null);

export function ResolveProvider({ children }: { children: ReactNode }) {
  const { accessToken, status: authStatus, user: authenticatedUser } = useAuth();
  const [state, setState] = useState<StoreShape>({
    organizations: [],
    selectedOrganizationId: "",
    workflows: [],
    cases: [],
    comments: [],
    auditEvents: [],
    documents: [],
    attachmentRelationships: [],
    users: [],
    approvalApprovers: [],
    teams: [],
    approvals: [],
    tasks: [],
    permissions: [],
    roles: [],
    userRoleAssignments: [],
    toast: null,
    busyAction: null,
  });
  const [ready, setReady] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const clearLoadErrors = useCallback(() => setLoadErrors([]), []);
  const approvalIdempotencyKeys = useRef(new Map<string, string>());
  const readyContext = useRef<{ userId: string; organizationId: string } | null>(null);

  const reload = useCallback(async () => {
    if (!accessToken || authStatus !== "authenticated" || !authenticatedUser) {
      setReady(false);
      readyContext.current = null;
      setState((current) => ({
        ...current,
        organizations: [],
        workflows: [],
        cases: [],
        comments: [],
        auditEvents: [],
        documents: [],
        attachmentRelationships: [],
        users: [],
        approvalApprovers: [],
        teams: [],
        approvals: [],
        tasks: [],
        permissions: [],
        roles: [],
        userRoleAssignments: [],
        selectedOrganizationId: "",
      }));
      return;
    }

    if (
      readyContext.current?.userId !== authenticatedUser.id ||
      readyContext.current?.organizationId !== authenticatedUser.organizationId
    ) {
      setReady(false);
    }
    setLoadErrors([]);
    const errors: string[] = [];
    const fresh: StoreShape = {
      organizations: [],
      selectedOrganizationId: authenticatedUser.organizationId,
      workflows: [],
      cases: [],
      comments: [],
      auditEvents: [],
      documents: [],
      attachmentRelationships: [],
      users: [],
      approvalApprovers: [],
      teams: [],
      approvals: [],
      tasks: [],
      permissions: [],
      roles: [],
      userRoleAssignments: [],
      toast: null,
      busyAction: null,
    };

    const read = async <T,>(label: string, operation: () => Promise<T>): Promise<T | null> => {
      try {
        return await operation();
      } catch (error) {
        errors.push(`${label}: ${error instanceof Error ? error.message : "Request failed"}`);
        return null;
      }
    };

    const [
      casePage,
      workflowPage,
      assignedTaskPage,
      userPage,
      approvalApproverPage,
      teamPage,
      roleResponse,
      permissionResponse,
      docPage,
      auditPage,
      organization,
      organizationPage,
    ] = await Promise.all([
      read("Cases", () => getAllPages<BackendEntity>("cases", "/api/v1/cases", accessToken)),
      authenticatedUser.permissions.includes("WORKFLOW_READ")
        ? read("Workflows", () =>
            getAllPages<BackendEntity>("workflows", "/api/v1/workflows", accessToken),
          )
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("TASK_READ")
        ? read("Assigned tasks", () =>
            getAllPages<BackendEntity>("workflows", "/api/v1/tasks/assigned", accessToken),
          )
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("USER_READ")
        ? read("Users", () => getAllPages<BackendEntity>("userTeam", "/api/v1/users", accessToken))
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("APPROVAL_REQUEST")
        ? read("Approval approvers", () =>
            getAllPages<BackendEntity>("userTeam", "/api/v1/users/approval-approvers", accessToken),
          )
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("TEAM_READ")
        ? read("Teams", () => getAllPages<BackendEntity>("userTeam", "/api/v1/teams", accessToken))
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("ROLE_READ")
        ? read("Roles", () =>
            apiRequest<{ roles: BackendEntity[] }>("rbac", "/api/v1/rbac/roles", accessToken),
          )
        : Promise.resolve(null),
      authenticatedUser.permissions.includes("ROLE_READ")
        ? read("Permissions", () =>
            apiRequest<{ permissions: BackendEntity[] }>(
              "rbac",
              "/api/v1/rbac/permissions",
              accessToken,
            ),
          )
        : Promise.resolve(null),
      read("Documents", () =>
        getAllPages<BackendEntity>("documents", "/api/v1/documents", accessToken),
      ),
      authenticatedUser.permissions.includes("AUDIT_READ")
        ? read("Audit", () => getAllPages<BackendEntity>("audit", "/api/v1/audit", accessToken))
        : Promise.resolve(null),
      read("Organization", () =>
        apiRequest<BackendEntity>(
          "organization",
          `/api/v1/organizations/${encodeURIComponent(authenticatedUser.organizationId)}`,
          accessToken,
        ),
      ),
      authenticatedUser.permissions.includes("ORG_LIST")
        ? read("Organizations", () =>
            getAllPages<BackendEntity>("organization", "/api/v1/organizations", accessToken),
          )
        : Promise.resolve(null),
    ]);

    const users: User[] =
      userPage?.content.map((item) => ({
        id: String(item.id),
        name: String(item.fullName || item.name || item.email),
        email: String(item.email),
        organizationId: String(item.organizationId),
        role: "Unassigned" as User["role"],
        status: item.status === "ACTIVE" ? ("active" as const) : ("disabled" as const),
        teamId: typeof item.teamId === "string" ? item.teamId : null,
      })) ?? [];
    fresh.approvalApprovers =
      approvalApproverPage?.content.map((item) => ({
        id: String(item.id),
        name: String(item.name || ""),
      })) ?? [];
    const teams: Team[] =
      teamPage?.content.map((item) => ({
        id: String(item.id),
        name: String(item.name),
        description: String(item.description || ""),
        ...(typeof item.organizationId === "string" ? { organizationId: item.organizationId } : {}),
        status: item.status === "ACTIVE" ? ("active" as const) : ("disabled" as const),
      })) ?? [];
    const teamMemberPages = await Promise.all(
      teams.map((team) =>
        read(`Members for ${team.name}`, () =>
          getAllPages<BackendEntity>(
            "userTeam",
            `/api/v1/teams/${encodeURIComponent(team.id)}/members`,
            accessToken,
          ),
        ),
      ),
    );
    teams.forEach((team, index) => {
      team.memberIds = (teamMemberPages[index]?.content || []).map((member) =>
        String(member["userId"]),
      );
    });
    const roles =
      roleResponse?.roles.map((item) => ({
        id: String(item.id),
        name: String(item.name),
        description: String(item.description || ""),
        isSystemRole: Boolean(item.isSystemRole),
        permissionIds: Array.isArray(item.permissionIds) ? item.permissionIds.map(String) : [],
      })) ?? [];
    const permissions =
      permissionResponse?.permissions.map((item) => ({
        id: String(item.id),
        code: String(item.code),
        description: String(item.description || ""),
      })) ?? [];
    const workflows = (
      await Promise.all(
        (workflowPage?.content ?? []).map(async (item) => {
          const detail = await read(`Workflow ${String(item.name || item.id)}`, () =>
            apiRequest<BackendEntity>(
              "workflows",
              `/api/v1/workflows/${encodeURIComponent(String(item.id))}`,
              accessToken,
            ),
          );
          return detail ? mapWorkflowEntity(detail, authenticatedUser.organizationId) : null;
        }),
      )
    ).filter((workflow): workflow is Workflow => workflow !== null);

    const cases: CaseRecord[] =
      casePage?.content.map((item) => ({
        id: String(item.id),
        ref: String(item.ref || ""),
        title: String(item.title || ""),
        summary: String(item.summary || ""),
        organizationId: String(item.organizationId || authenticatedUser.organizationId),
        ...(typeof item.ownerUserId === "string" ? { ownerUserId: item.ownerUserId } : {}),
        assignedRoleIds: Array.isArray(item.assignedRoleIds)
          ? item.assignedRoleIds.map(String)
          : [],
        assignedUserIds: Array.isArray(item.assignedUserIds)
          ? item.assignedUserIds.map(String)
          : [],
        assignedTeamIds: Array.isArray(item.assignedTeamIds)
          ? item.assignedTeamIds.map(String)
          : [],
        relatedUserIds: Array.isArray(item.relatedUserIds) ? item.relatedUserIds.map(String) : [],
        relatedRoleIds: Array.isArray(item.relatedRoleIds) ? item.relatedRoleIds.map(String) : [],
        ...(typeof item.assignedUserId === "string" ? { assignedUserId: item.assignedUserId } : {}),
        ...(typeof item.assignedTeamId === "string" ? { assignedTeamId: item.assignedTeamId } : {}),
        ...(typeof item.createdBy === "string" ? { createdBy: item.createdBy } : {}),
        workflowId: typeof item.workflowId === "string" ? item.workflowId : "",
        ...(typeof item.lifecycleState === "string" ? { lifecycleState: item.lifecycleState } : {}),
        stageIndex: 0,
        status: ["open", "in_review", "blocked", "resolved"].includes(String(item.status))
          ? (item.status as CaseRecord["status"])
          : "open",
        priority: ["low", "medium", "high"].includes(String(item.priority))
          ? (item.priority as CaseRecord["priority"])
          : "medium",
        owner: users.find((user) => user.id === item.ownerUserId)?.name || String(item.owner || ""),
        completed: [],
        createdAt: String(item.createdAt || ""),
        version: Number(item.version || 1),
      })) ?? [];

    const tasks: TaskRecord[] = [];
    const approvals: ApprovalRequest[] = [];
    const comments: Comment[] = [];
    await Promise.all(
      cases.map(async (caseRecord) => {
        const [taskPage, approvalPage, commentPage, instance] = await Promise.all([
          read(`Tasks for ${caseRecord.ref}`, () =>
            getAllPages<BackendEntity>(
              "workflows",
              `/api/v1/cases/${caseRecord.id}/tasks`,
              accessToken,
            ),
          ),
          read(`Approvals for ${caseRecord.ref}`, () =>
            getAllPages<BackendEntity>(
              "workflows",
              `/api/v1/cases/${caseRecord.id}/approvals`,
              accessToken,
            ),
          ),
          read(`Comments for ${caseRecord.ref}`, () =>
            getAllPages<BackendEntity>(
              "cases",
              `/api/v1/cases/${caseRecord.id}/comments`,
              accessToken,
            ),
          ),
          read(`Workflow instance for ${caseRecord.ref}`, () =>
            apiRequest<BackendEntity | null>(
              "workflows",
              `/api/v1/cases/${caseRecord.id}/workflow-instance`,
              accessToken,
            ),
          ),
        ]);
        for (const item of taskPage?.content || []) {
          tasks.push(
            mapTaskEntity(item, caseRecord.id, authenticatedUser.organizationId, users, teams, {
              id: authenticatedUser.id,
              name: authenticatedUser.fullName || authenticatedUser.email,
            }),
          );
        }
        for (const item of approvalPage?.content || []) {
          approvals.push({
            id: String(item.id),
            caseId: caseRecord.id,
            ...(typeof item.templateNodeId === "string"
              ? { templateNodeId: item.templateNodeId }
              : {}),
            organizationId: authenticatedUser.organizationId,
            ...(typeof item.requestedBy === "string"
              ? { requestedByUserId: item.requestedBy }
              : {}),
            ...(item.approverType === "user" ? { approverUserId: String(item.approverId) } : {}),
            ...(item.approverType === "role" ? { approvalRoleId: String(item.approverId) } : {}),
            requestedBy: String(item.requestedBy || ""),
            approver:
              item.approverType === "user"
                ? users.find((user) => user.id === item.approverId)?.name || ""
                : roles.find((role) => role.id === item.approverId)?.name || "",
            status: item.status as ApprovalRequest["status"],
            reason: String(item.reason || ""),
            requestSubmissions: Array.isArray(item.requestSubmissions)
              ? (item.requestSubmissions as BackendEntity[]).map((submission) => ({
                  id: String(submission.id),
                  requesterUserId: String(submission.requesterUserId || ""),
                  requestText: String(submission.requestText || ""),
                  createdAt: String(submission.createdAt || ""),
                }))
              : [],
            feedback: Array.isArray(item.feedback)
              ? (item.feedback as BackendEntity[]).map((feedback) => ({
                  id: String(feedback.id),
                  reviewerUserId: String(feedback.reviewerUserId || ""),
                  feedbackText: String(feedback.feedbackText || ""),
                  createdAt: String(feedback.createdAt || ""),
                }))
              : [],
            decisionNotes: typeof item.decisionNote === "string" ? item.decisionNote : null,
            createdAt: String(item.createdAt || ""),
            decidedAt: typeof item.decidedAt === "string" ? item.decidedAt : null,
            expiresAt: typeof item.expiresAt === "string" ? item.expiresAt : null,
          });
        }
        for (const item of commentPage?.content || []) {
          comments.push({
            id: String(item.id),
            caseId: caseRecord.id,
            author: String(item.authorName || item.authorId || ""),
            body: String(item.body || ""),
            parentId: typeof item.parentId === "string" ? item.parentId : null,
            createdAt: String(item.createdAt || ""),
            isEdited: Boolean(item.isEdited),
          });
        }
        if (instance?.currentStage && typeof instance.currentStage === "object") {
          const current = instance.currentStage as BackendEntity;
          caseRecord.stageIndex = getWorkflowStageIndex(
            workflows.find((workflow) => workflow.id === caseRecord.workflowId),
            current,
          );
          if (typeof current.id === "string") caseRecord.currentStageId = current.id;
        }
        if (typeof instance?.id === "string") caseRecord.workflowInstanceId = instance.id;
        const completedNodeIds = [
          ...tasks
            .filter((task) => task.caseId === caseRecord.id && task.status === "completed")
            .map((task) => task.templateNodeId)
            .filter((nodeId): nodeId is string => Boolean(nodeId)),
          ...approvals
            .filter(
              (approval) => approval.caseId === caseRecord.id && approval.status === "approved",
            )
            .map((approval) => approval.templateNodeId)
            .filter((nodeId): nodeId is string => Boolean(nodeId)),
        ];
        caseRecord.completed = completedNodeIds;
      }),
    );

    for (const item of assignedTaskPage?.content || []) {
      const task = mapTaskEntity(
        item,
        String(item.caseId || ""),
        authenticatedUser.organizationId,
        users,
        teams,
        { id: authenticatedUser.id, name: authenticatedUser.fullName || authenticatedUser.email },
      );
      if (!tasks.some((existing) => existing.id === task.id)) tasks.push(task);
    }

    fresh.cases = cases;
    fresh.workflows = workflows || [];
    fresh.users = users;
    fresh.teams = teams;
    fresh.roles = roles;
    fresh.permissions = permissions;
    fresh.tasks = tasks;
    fresh.approvals = approvals;
    fresh.comments = comments;
    fresh.auditEvents = (auditPage?.content || []).map((item) => ({
      id: String(item.id),
      caseId: typeof item.caseId === "string" ? item.caseId : "",
      actor: String(item.actorId || "System"),
      action: String(item.action || ""),
      resourceType: String(item.resourceType || "case").toLowerCase() as AuditEvent["resourceType"],
      resourceId: String(item.resourceId || ""),
      details: String(item.details || ""),
      timestamp: String(item.timestamp || ""),
    }));
    fresh.documents = (docPage?.content || []).map((item) => ({
      id: String(item.id),
      caseId: typeof item.caseId === "string" ? item.caseId : "",
      organizationId: String(item.organizationId || authenticatedUser.organizationId),
      fileId: String(item.id),
      filename: String(item.filename || ""),
      mimeType: String(item.mimeType || "application/octet-stream"),
      sizeBytes: Number(item.sizeBytes || 0),
      uploadedBy: String(item.uploadedBy || ""),
      createdAt: String(item.createdAt || ""),
      scanStatus: String(
        item.scanStatus || "pending",
      ).toLowerCase() as DocumentRecord["scanStatus"],
    }));
    fresh.attachmentRelationships = (docPage?.content || []).flatMap((item) =>
      (Array.isArray(item.associations) ? (item.associations as BackendEntity[]) : []).map(
        (association) => ({
          id: String(association.id),
          fileId: String(item.id),
          entityType: String(association.resourceType) as AttachmentRelationship["entityType"],
          entityId: String(association.resourceId),
          uploadedAt: String(association.createdAt || item.createdAt || ""),
          uploadedBy: String(association.createdBy || item.uploadedBy || ""),
          ...(association.description ? { description: String(association.description) } : {}),
        }),
      ),
    );
    fresh.organizations = organizationPage
      ? organizationPage.content.map((item) => ({
          id: String(item.id),
          name: String(item.name || ""),
          slug: String(item.slug || ""),
          status: item.status === "SUSPENDED" ? ("SUSPENDED" as const) : ("ACTIVE" as const),
          createdAt: String(item.createdAt || ""),
        }))
      : organization && typeof organization.id === "string"
        ? [
            {
              id: String(organization.id),
              name: String(organization.name || ""),
              slug: String(organization.slug || ""),
              status: organization.status as Organization["status"],
              createdAt: String(organization.createdAt || ""),
            },
          ]
        : [];
    const userRoleResponses = authenticatedUser.permissions.includes("ROLE_READ")
      ? await Promise.all(
          users.map((user) =>
            read(`Roles for ${user.name}`, () =>
              apiRequest<{ roles: BackendEntity[] }>(
                "userTeam",
                `/api/v1/users/${encodeURIComponent(user.id)}/roles`,
                accessToken,
              ),
            ),
          ),
        )
      : [];
    fresh.userRoleAssignments = userRoleResponses.flatMap((response, index) => {
      const user = users[index];
      return user
        ? (response?.roles || []).map((item) => ({
            userId: user.id,
            roleId: String(item.id || item.roleId),
            assignedAt: String(item.assignedAt || ""),
          }))
        : [];
    });
    fresh.users = fresh.users.map((user) => {
      const assignment = fresh.userRoleAssignments.find((item) => item.userId === user.id);
      const role = roles.find((item) => item.id === assignment?.roleId);
      const normalized = role?.name.toLowerCase() || "";
      const displayRole: User["role"] = normalized.includes("admin")
        ? "Administrator"
        : normalized.includes("manager")
          ? "Manager"
          : normalized.includes("analyst")
            ? "Investigator"
            : assignment
              ? "Reviewer"
              : "Unassigned";
      return { ...user, role: displayRole };
    });

    setState(fresh);
    setLoadErrors(errors);
    setReady(true);
    readyContext.current = {
      userId: authenticatedUser.id,
      organizationId: authenticatedUser.organizationId,
    };
  }, [accessToken, authStatus, authenticatedUser]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const recordMutationError = useCallback((label: string, error: unknown) => {
    console.error(`${label} failed`, error);
    setState((current) => ({ ...current, busyAction: null }));
  }, []);

  const runBackendMutation = useCallback(
    async <T,>(label: string, operation: () => Promise<T>): Promise<T> => {
      setState((current) => ({ ...current, busyAction: label }));
      let result: T;
      try {
        result = await operation();
      } catch (error) {
        recordMutationError(label, error);
        try {
          await reload();
        } catch (refreshError) {
          console.error(`State refresh after ${label} failed`, refreshError);
        }
        throw error;
      }
      try {
        await reload();
      } catch (refreshError) {
        console.error(`State refresh after ${label} succeeded, but failed`, refreshError);
      }
      setState((current) => ({
        ...current,
        busyAction: null,
        toast: { id: uid(), title: label, description: "Saved to the service.", tone: "success" },
      }));
      return result;
    },
    [recordMutationError, reload],
  );

  const getApprovalIdempotencyKey = useCallback(
    (approvalId: string, decision: string, note: string) => {
      const operation = `${approvalId}:${decision}:${note}`;
      let key = approvalIdempotencyKeys.current.get(operation);
      if (!key) {
        key = newIdempotencyKey();
        approvalIdempotencyKeys.current.set(operation, key);
      }
      return key;
    },
    [],
  );

  const updateOrganizationStatus = useCallback(
    (id: string, status: Organization["status"]) =>
      runBackendMutation(
        status === "ACTIVE" ? "Organization reactivated" : "Organization suspended",
        () =>
          apiRequest<void>(
            "organization",
            `/api/v1/organizations/${encodeURIComponent(id)}/status`,
            accessToken ?? "",
            { method: "PATCH", body: { status } },
          ),
      ),
    [accessToken, runBackendMutation],
  );

  const updateOrganization: StoreApi["updateOrganization"] = useCallback(
    (id, patch) =>
      runBackendMutation("Organization profile updated", () =>
        apiRequest(
          "organization",
          `/api/v1/organizations/${encodeURIComponent(id)}`,
          accessToken ?? "",
          { method: "PATCH", body: patch },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const notify = useCallback(
    (title: string, description?: string, tone: PrototypeToast["tone"] = "success") => {
      setState((s) => ({
        ...s,
        toast: { id: uid(), title, description: description ?? "", tone },
      }));
    },
    [],
  );

  const clearToast = useCallback((toastId?: string) => {
    setState((s) => (!toastId || s.toast?.id === toastId ? { ...s, toast: null } : s));
  }, []);

  const createWorkflow: StoreApi["createWorkflow"] = useCallback(
    async (input) =>
      runBackendMutation("Workflow created", async () => {
        if (input.status === "archived") {
          throw new Error("A workflow must be created as a draft before it can be archived.");
        }
        let response = await apiRequest<BackendEntity>(
          "workflows",
          "/api/v1/workflows",
          accessToken ?? "",
          {
            method: "POST",
            body: { name: input.name, description: input.description },
          },
        );
        if (input.status === "active") {
          response = await apiRequest<BackendEntity>(
            "workflows",
            `/api/v1/workflows/${encodeURIComponent(String(response.id))}/activate`,
            accessToken ?? "",
            { method: "POST" },
          );
        }
        return mapWorkflowEntity(response, input.organizationId);
      }),
    [accessToken, runBackendMutation],
  );

  const updateWorkflow: StoreApi["updateWorkflow"] = useCallback(
    async (id, patch) =>
      runBackendMutation("Workflow updated", async () => {
        const current = state.workflows.find((workflow) => workflow.id === id);
        if (!current) throw new Error("Workflow is no longer available. Reload and try again.");
        const workflowPath = `/api/v1/workflows/${encodeURIComponent(id)}`;
        let persistedNodeIds: Record<string, string> | undefined;
        if (patch.name !== undefined || patch.description !== undefined) {
          await apiRequest("workflows", workflowPath, accessToken ?? "", {
            method: "PATCH",
            body: {
              ...(patch.name !== undefined ? { name: patch.name } : {}),
              ...(patch.description !== undefined ? { description: patch.description } : {}),
            },
          });
        }
        if (patch.stages) {
          persistedNodeIds = await persistWorkflowStages(
            id,
            current.stages,
            patch.stages,
            accessToken ?? "",
          );
        }
        if (patch.status === "active" && current.status !== "active") {
          await apiRequest("workflows", `${workflowPath}/activate`, accessToken ?? "", {
            method: "POST",
          });
        } else if (patch.status === "archived" && current.status !== "archived") {
          await apiRequest("workflows", workflowPath, accessToken ?? "", { method: "DELETE" });
        } else if (patch.status === "draft" && current.status !== "draft") {
          throw new Error(
            "The workflow service does not support reverting an active workflow to draft.",
          );
        }
        return persistedNodeIds;
      }),
    [accessToken, runBackendMutation, state.workflows],
  );

  const deleteWorkflow: StoreApi["deleteWorkflow"] = useCallback(
    async (id) =>
      runBackendMutation("Workflow archived", () =>
        apiRequest("workflows", `/api/v1/workflows/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "DELETE",
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const createCase: StoreApi["createCase"] = useCallback(
    async (input) =>
      runBackendMutation("Case created", async () => {
        const owner = state.users.find(
          (user) =>
            user.id === input.owner || user.name.toLowerCase() === input.owner.trim().toLowerCase(),
        );
        const body = {
          title: input.title,
          summary: input.summary,
          workflowId: input.workflowId || null,
          priority: input.priority,
          ...(input.ownerUserId || owner?.id
            ? { ownerUserId: input.ownerUserId || owner?.id }
            : {}),
          ...(input.assignedUserIds ? { assignedUserIds: input.assignedUserIds } : {}),
          ...(input.assignedTeamIds ? { assignedTeamIds: input.assignedTeamIds } : {}),
        };
        const caseIdempotencyKey = input.idempotencyKey || newIdempotencyKey();
        const response = await apiRequest<BackendEntity>(
          "cases",
          "/api/v1/cases",
          accessToken ?? "",
          {
            method: "POST",
            headers: { "Idempotency-Key": caseIdempotencyKey },
            body,
          },
        );
        let workflowProvisioningState: CaseRecord["workflowProvisioningState"] = input.workflowId
          ? "COMPLETED"
          : "NOT_REQUIRED";
        if (input.workflowId) {
          const instancePath = `/api/v1/cases/${encodeURIComponent(String(response.id))}/workflow-instance`;
          const workflowInstanceKey =
            "case-workflow-instance:" + response.organizationId + ":" + response.id;
          try {
            await apiRequest("workflows", instancePath, accessToken ?? "", {
              method: "POST",
              headers: { "Idempotency-Key": workflowInstanceKey },
              body: {
                workflowId: input.workflowId,
              },
            });
          } catch (creationError) {
            let existingInstance: BackendEntity | null = null;
            try {
              existingInstance = await apiRequest<BackendEntity>(
                "workflows",
                instancePath,
                accessToken ?? "",
              );
            } catch {
              existingInstance = null;
            }
            if (
              existingInstance &&
              String(existingInstance.workflowId).toLowerCase() !== input.workflowId.toLowerCase()
            ) {
              throw creationError;
            }
            if (!existingInstance) {
              let provisioning: BackendEntity | null = null;
              try {
                provisioning = await apiRequest<BackendEntity>(
                  "cases",
                  `/api/v1/cases/${encodeURIComponent(String(response.id))}/workflow-instance/provisioning`,
                  accessToken ?? "",
                );
              } catch {
                throw creationError;
              }
              const stateValue = String(provisioning["state"] || "").toUpperCase();
              if (stateValue === "PENDING" || stateValue === "PROCESSING") {
                workflowProvisioningState = stateValue;
              } else if (stateValue === "COMPLETED") {
                workflowProvisioningState = "COMPLETED";
              } else {
                throw new Error(
                  stateValue === "FAILED"
                    ? `The case was saved, but workflow setup failed: ${String(provisioning["last_error"] || "Workflow rejected the configuration.")}`
                    : creationError instanceof Error
                      ? creationError.message
                      : "Workflow creation failed.",
                );
              }
            }
          }
        }
        return {
          id: String(response.id),
          ref: String(response.ref || ""),
          title: String(response.title || input.title),
          summary: String(response.summary || input.summary),
          organizationId: String(response.organizationId || input.organizationId || ""),
          ...(typeof response.createdBy === "string" ? { createdBy: response.createdBy } : {}),
          ...(typeof response.ownerUserId === "string"
            ? { ownerUserId: response.ownerUserId }
            : response.ownerUserId === null
              ? { ownerUserId: null }
              : input.ownerUserId
                ? { ownerUserId: input.ownerUserId }
                : {}),
          assignedUserIds: Array.isArray(response.assignedUserIds)
            ? response.assignedUserIds.map(String)
            : (input.assignedUserIds ?? []),
          assignedTeamIds: Array.isArray(response.assignedTeamIds)
            ? response.assignedTeamIds.map(String)
            : (input.assignedTeamIds ?? []),
          ...(typeof response.assignedUserId === "string"
            ? { assignedUserId: response.assignedUserId }
            : {}),
          ...(typeof response.assignedTeamId === "string"
            ? { assignedTeamId: response.assignedTeamId }
            : {}),
          workflowId: typeof response.workflowId === "string" ? response.workflowId : "",
          workflowProvisioningState,
          stageIndex: 0,
          ...(typeof response.lifecycleState === "string"
            ? { lifecycleState: response.lifecycleState }
            : {}),
          status: response.status as CaseRecord["status"],
          priority: String(
            response.priority || input.priority,
          ).toLowerCase() as CaseRecord["priority"],
          owner:
            owner?.name ||
            (input.ownerUserId === authenticatedUser.id
              ? authenticatedUser.fullName || authenticatedUser.email
              : ""),
          completed: [],
          createdAt: String(response.createdAt || ""),
          version: Number(response.version || 1),
        };
      }),
    [accessToken, authenticatedUser, runBackendMutation, state.users],
  );

  const updateCase: StoreApi["updateCase"] = useCallback(
    (id, patch) =>
      runBackendMutation("Case updated", async () => {
        const current = state.cases.find((item) => item.id === id);
        if (!current) throw new Error("Case is no longer available. Reload and try again.");
        if (patch.stageIndex !== undefined) {
          if (patch.stageIndex <= current.stageIndex) {
            throw new Error("Workflow stages cannot be moved backward from the case screen.");
          }
          if (!patch.stageConviction?.trim()) {
            throw new Error("A conviction note is required to advance the workflow stage.");
          }
          await apiRequest(
            "cases",
            `/api/v1/cases/${encodeURIComponent(id)}/workflow-instance/stage-advance`,
            accessToken ?? "",
            {
              method: "POST",
              headers: {
                "If-Match": String(current.version ?? 1),
                "Idempotency-Key": patch.stageIdempotencyKey || newIdempotencyKey(),
              },
              body: { convictionNote: patch.stageConviction.trim() },
            },
          );
          return;
        }

        let version = current.version ?? 1;
        const fields = {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.workflowId !== undefined ? { workflowId: patch.workflowId } : {}),
        };
        if (Object.keys(fields).length > 0) {
          const response = await apiRequest<BackendEntity>(
            "cases",
            `/api/v1/cases/${encodeURIComponent(id)}`,
            accessToken ?? "",
            { method: "PATCH", headers: { "If-Match": String(version) }, body: fields },
          );
          version = Number(response.version || version);
        }
        if (patch.owner !== undefined && patch.owner !== current.owner) {
          const owner = state.users.find(
            (user) =>
              user.id === patch.owner ||
              user.name.toLowerCase() === patch.owner?.trim().toLowerCase(),
          );
          if (!owner) throw new Error("Select an existing user to assign as the case owner.");
          const response = await apiRequest<BackendEntity>(
            "cases",
            `/api/v1/cases/${encodeURIComponent(id)}/assignments`,
            accessToken ?? "",
            {
              method: "PUT",
              headers: { "If-Match": String(version) },
              body: { ownerUserId: owner.id },
            },
          );
          version = Number(response.version || version);
        }
        if (patch.status !== undefined && patch.status !== current.status) {
          if (patch.status === "blocked") {
            const reason = window.prompt("Why is this case blocked?");
            if (!reason?.trim())
              throw new Error("Blocking the case was cancelled; a reason is required.");
            await apiRequest(
              "cases",
              `/api/v1/cases/${encodeURIComponent(id)}/block`,
              accessToken ?? "",
              {
                method: "POST",
                headers: { "If-Match": String(version) },
                body: { reason: reason.trim() },
              },
            );
          } else if (current.status === "blocked") {
            await apiRequest(
              "cases",
              `/api/v1/cases/${encodeURIComponent(id)}/block`,
              accessToken ?? "",
              { method: "DELETE", headers: { "If-Match": String(version) } },
            );
          } else {
            const lifecycleTarget =
              patch.status === "in_review"
                ? "REVIEW"
                : patch.status === "resolved"
                  ? "RESOLVED"
                  : ["REJECTED", "APPROVED", "RESOLVED"].includes(current.lifecycleState || "")
                    ? "REOPENED"
                    : null;
            if (!lifecycleTarget) {
              throw new Error(
                "The requested status change is not a valid case lifecycle transition.",
              );
            }
            await apiRequest(
              "cases",
              `/api/v1/cases/${encodeURIComponent(id)}/transitions`,
              accessToken ?? "",
              {
                method: "POST",
                headers: { "If-Match": String(version) },
                body: { targetLifecycleState: lifecycleTarget },
              },
            );
          }
        }
      }),
    [accessToken, runBackendMutation, state.cases, state.users],
  );

  const deleteCase: StoreApi["deleteCase"] = useCallback(
    (id) => {
      const current = state.cases.find((item) => item.id === id);
      if (!current) return Promise.reject(new Error("Case is no longer available."));
      return runBackendMutation("Case archived", () =>
        apiRequest("cases", `/api/v1/cases/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "DELETE",
          headers: { "If-Match": String(current.version ?? 1) },
        }),
      );
    },
    [accessToken, runBackendMutation, state.cases],
  );

  const toggleNode: StoreApi["toggleNode"] = useCallback(
    (caseId, nodeId) =>
      runBackendMutation("Task completion", async () => {
        const task = state.tasks.find(
          (item) => item.caseId === caseId && item.templateNodeId === nodeId,
        );
        if (!task) throw new Error("No runtime task is linked to this workflow node.");
        if (task.status === "completed") {
          throw new Error("Completed runtime tasks cannot be reopened from the workflow view.");
        }
        await apiRequest(
          "workflows",
          `/api/v1/tasks/${encodeURIComponent(task.id)}/complete`,
          accessToken ?? "",
          { method: "POST" },
        );
      }),
    [accessToken, runBackendMutation, state.tasks],
  );

  const addComment: StoreApi["addComment"] = useCallback(
    (caseId, _author, body, parentId = null) =>
      runBackendMutation("Comment added", () =>
        apiRequest(
          "cases",
          `/api/v1/cases/${encodeURIComponent(caseId)}/comments`,
          accessToken ?? "",
          { method: "POST", body: { body, parentId } },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const approveRequest: StoreApi["approveRequest"] = useCallback(
    (id, notes) =>
      runBackendMutation("Approval approved", () =>
        apiRequest(
          "workflows",
          `/api/v1/approvals/${encodeURIComponent(id)}/approve`,
          accessToken ?? "",
          {
            method: "POST",
            headers: {
              "Idempotency-Key": getApprovalIdempotencyKey(id, "approved", notes),
            },
            body: { decisionNote: notes },
          },
        ),
      ),
    [accessToken, getApprovalIdempotencyKey, runBackendMutation],
  );

  const requestApprovalChanges: StoreApi["requestApprovalChanges"] = useCallback(
    (id, feedback) =>
      runBackendMutation("Changes requested", () =>
        apiRequest(
          "workflows",
          `/api/v1/approvals/${encodeURIComponent(id)}/request-changes`,
          accessToken ?? "",
          {
            method: "POST",
            headers: {
              "Idempotency-Key": getApprovalIdempotencyKey(id, "changes_requested", feedback),
            },
            body: { decisionNote: feedback },
          },
        ),
      ),
    [accessToken, getApprovalIdempotencyKey, runBackendMutation],
  );

  const createApproval: StoreApi["createApproval"] = useCallback(
    async (input) => {
      await runBackendMutation("Approval requested", () =>
        apiRequest(
          "workflows",
          `/api/v1/cases/${encodeURIComponent(input.caseId)}/approvals`,
          accessToken ?? "",
          {
            method: "POST",
            body: {
              workflowInstanceId: input.workflowInstanceId,
              stageId: input.stageId,
              title: input.title,
              approver: input.approver,
              reason: input.reason,
              expiresAt: input.expiresAt,
            },
          },
        ),
      );
    },
    [accessToken, runBackendMutation],
  );

  const submitApprovalRequest: StoreApi["submitApprovalRequest"] = useCallback(
    (approvalId, requestText) =>
      runBackendMutation("Approval request submitted", () =>
        apiRequest(
          "workflows",
          `/api/v1/approvals/${encodeURIComponent(approvalId)}/submissions`,
          accessToken ?? "",
          { method: "POST", body: { requestText } },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const createTask: StoreApi["createTask"] = useCallback(
    async (input) =>
      runBackendMutation("Task created", async () => {
        const caseRecord = state.cases.find((item) => item.id === input.caseId);
        const stage = caseRecord
          ? state.workflows.find((workflow) => workflow.id === caseRecord.workflowId)?.stages[
              caseRecord.stageIndex
            ]
          : undefined;
        if (input.requiredForStage && (!caseRecord?.workflowInstanceId || !stage?.id)) {
          throw new Error(
            "A required-for-stage task needs an active workflow instance and current stage.",
          );
        }
        const response = await apiRequest<BackendEntity>(
          "workflows",
          `/api/v1/cases/${encodeURIComponent(input.caseId)}/tasks`,
          accessToken ?? "",
          {
            method: "POST",
            body: {
              caseId: input.caseId,
              title: input.title,
              description: input.description,
              priority: input.priority,
              assigneeUserId: input.assigneeUserId ?? null,
              assigneeTeamId: input.assigneeTeamId ?? null,
              dueDate: input.dueDate,
              requiredForStage: input.requiredForStage,
              dependsOnTaskIds:
                input.dependsOnTaskIds ?? (input.dependsOnTaskId ? [input.dependsOnTaskId] : []),
              ...(input.requiredForStage
                ? { workflowInstanceId: caseRecord!.workflowInstanceId, stageId: stage!.id }
                : {}),
            },
          },
        );
        return {
          id: String(response.id),
          caseId: input.caseId,
          ...(typeof response.workflowInstanceId === "string"
            ? { workflowInstanceId: response.workflowInstanceId }
            : {}),
          ...(typeof response.stageId === "string" ? { stageId: response.stageId } : {}),
          title: String(response.title || input.title),
          description: String(response.description || input.description),
          status: response.status as TaskRecord["status"],
          priority: response.priority as TaskRecord["priority"],
          assignee: input.assignee,
          assigneeTeamId:
            typeof response.assigneeTeamId === "string" ? response.assigneeTeamId : null,
          dueDate: typeof response.dueDate === "string" ? response.dueDate : null,
          requiredForStage: Boolean(response.requiredForStage),
          dependsOnTaskIds: Array.isArray(response.dependsOnTaskIds)
            ? response.dependsOnTaskIds.map(String)
            : (input.dependsOnTaskIds ?? (input.dependsOnTaskId ? [input.dependsOnTaskId] : [])),
          dependsOnTaskId:
            (input.dependsOnTaskIds ?? (input.dependsOnTaskId ? [input.dependsOnTaskId] : []))[0] ??
            null,
          completedAt: null,
          createdAt: String(response.createdAt || ""),
        };
      }),
    [accessToken, runBackendMutation, state.cases, state.workflows],
  );

  const updateTask: StoreApi["updateTask"] = useCallback(
    (id, patch) =>
      runBackendMutation("Task updated", async () => {
        if (patch.status === "completed") {
          await apiRequest(
            "workflows",
            `/api/v1/tasks/${encodeURIComponent(id)}/complete`,
            accessToken ?? "",
            { method: "POST" },
          );
          return;
        }
        if (patch.status === "cancelled") {
          throw new Error(
            "The runtime task API does not support setting cancelled status directly.",
          );
        }
        const body = {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.assigneeUserId !== undefined ? { assigneeUserId: patch.assigneeUserId } : {}),
          ...(patch.assigneeTeamId !== undefined ? { assigneeTeamId: patch.assigneeTeamId } : {}),
          ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
          ...(patch.requiredForStage !== undefined
            ? { requiredForStage: patch.requiredForStage }
            : {}),
          ...(patch.dependsOnTaskIds !== undefined || patch.dependsOnTaskId !== undefined
            ? {
                dependsOnTaskIds:
                  patch.dependsOnTaskIds ?? (patch.dependsOnTaskId ? [patch.dependsOnTaskId] : []),
              }
            : {}),
        };
        if (Object.keys(body).length === 0) return;
        await apiRequest(
          "workflows",
          `/api/v1/tasks/${encodeURIComponent(id)}`,
          accessToken ?? "",
          { method: "PATCH", body },
        );
      }),
    [accessToken, runBackendMutation],
  );

  const deleteTask: StoreApi["deleteTask"] = useCallback(
    (id) =>
      runBackendMutation("Task deleted", () =>
        apiRequest("workflows", `/api/v1/tasks/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "DELETE",
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const completeTask: StoreApi["completeTask"] = useCallback(
    (id) =>
      runBackendMutation("Task completed", () =>
        apiRequest(
          "workflows",
          `/api/v1/tasks/${encodeURIComponent(id)}/complete`,
          accessToken ?? "",
          { method: "POST" },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const createRole: StoreApi["createRole"] = useCallback(
    (input) =>
      runBackendMutation("Role created", async () => {
        const role = await apiRequest<BackendEntity>(
          "rbac",
          "/api/v1/rbac/roles",
          accessToken ?? "",
          {
            method: "POST",
            body: {
              name: input.name,
              description: input.description,
              permissionIds: input.permissionIds,
            },
          },
        );
        return {
          id: String(role.id),
          name: String(role.name),
          description: String(role.description || ""),
          isSystemRole: Boolean(role.isSystemRole),
          permissionIds: Array.isArray(role.permissionIds) ? role.permissionIds.map(String) : [],
        };
      }),
    [accessToken, runBackendMutation],
  );

  const updateRole: StoreApi["updateRole"] = useCallback(
    (id, patch) =>
      runBackendMutation("Role updated", () =>
        apiRequest("rbac", `/api/v1/rbac/roles/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "PATCH",
          body: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.permissionIds !== undefined ? { permissionIds: patch.permissionIds } : {}),
          },
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const deleteRole: StoreApi["deleteRole"] = useCallback(
    (id) =>
      runBackendMutation("Role deleted", () =>
        apiRequest("rbac", `/api/v1/rbac/roles/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "DELETE",
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const assignRole: StoreApi["assignRole"] = useCallback(
    (userId, roleId) =>
      runBackendMutation("Role assigned", async () => {
        const existing = await apiRequest<{ roles: BackendEntity[] }>(
          "userTeam",
          `/api/v1/users/${encodeURIComponent(userId)}/roles`,
          accessToken ?? "",
        );
        if (existing.roles.some((role) => String(role.id || role.roleId) === roleId)) return;
        await apiRequest(
          "userTeam",
          `/api/v1/users/${encodeURIComponent(userId)}/roles`,
          accessToken ?? "",
          { method: "POST", body: { roleId, isPrimary: true } },
        );
      }),
    [accessToken, runBackendMutation],
  );

  const revokeRole: StoreApi["revokeRole"] = useCallback(
    (userId, roleId) =>
      runBackendMutation("Role revoked", () =>
        apiRequest(
          "userTeam",
          `/api/v1/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
          accessToken ?? "",
          { method: "DELETE" },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const updateUserStatus: StoreApi["updateUserStatus"] = useCallback(
    (id, status) =>
      runBackendMutation("User status updated", () =>
        apiRequest("userTeam", `/api/v1/users/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "PATCH",
          body: { status: status === "active" ? "ACTIVE" : "INACTIVE" },
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const updateUser: StoreApi["updateUser"] = useCallback(
    (id, patch) =>
      runBackendMutation("User profile updated", () =>
        apiRequest("userTeam", `/api/v1/users/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "PATCH",
          body: { fullName: patch.name, email: patch.email },
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const createUser: StoreApi["createUser"] = useCallback(
    (input) =>
      runBackendMutation("User created and invitation sent", async () => {
        const existingUsers = await getPage<BackendEntity>(
          "userTeam",
          "/api/v1/users",
          accessToken ?? "",
          { email: input.email, page: 0, size: 1 },
        );
        const response =
          existingUsers.content[0] ??
          (await apiRequest<BackendEntity>("userTeam", "/api/v1/users", accessToken ?? "", {
            method: "POST",
            headers: { "Idempotency-Key": input.idempotencyKey },
            body: {
              email: input.email,
              fullName: input.name,
              status: input.status === "active" ? "ACTIVE" : "INACTIVE",
              teamId: input.teamId,
            },
          }));
        const userId = String(response.id);
        const userRoles = await apiRequest<{ roles: BackendEntity[] }>(
          "userTeam",
          `/api/v1/users/${encodeURIComponent(userId)}/roles`,
          accessToken ?? "",
        );
        if (!userRoles.roles.some((role) => String(role.id || role.roleId) === input.roleId)) {
          await apiRequest(
            "userTeam",
            `/api/v1/users/${encodeURIComponent(userId)}/roles`,
            accessToken ?? "",
            { method: "POST", body: { roleId: input.roleId, isPrimary: true } },
          );
        }
        await apiRequest(
          "userTeam",
          `/api/v1/users/${encodeURIComponent(userId)}/invitations`,
          accessToken ?? "",
          { method: "POST" },
        );
        return {
          id: userId,
          name: String(response.fullName || input.name),
          email: String(response.email || input.email),
          organizationId: String(response.organizationId || ""),
          role: "Unassigned",
          status: response.status === "ACTIVE" ? "active" : "disabled",
          teamId: typeof response.teamId === "string" ? response.teamId : null,
        };
      }),
    [accessToken, runBackendMutation],
  );

  const createOrganization: StoreApi["createOrganization"] = useCallback(
    async (input) => {
      const organization = await runBackendMutation("Organization created", async () => {
        const response = await apiRequest<BackendEntity>(
          "organization",
          "/api/v1/organizations",
          accessToken ?? "",
          {
            method: "POST",
            headers: { "Idempotency-Key": input.idempotencyKey },
            body: {
              name: input.name,
              slug: input.slug,
              initialAdministratorEmail: input.initialAdministratorEmail,
            },
          },
        );
        return {
          id: String(response.id),
          name: String(response.name || input.name),
          slug: String(response.slug || input.slug),
          status: response.status === "SUSPENDED" ? ("SUSPENDED" as const) : ("ACTIVE" as const),
          createdAt: String(response.createdAt || ""),
        };
      });
      setState((current) => ({
        ...current,
        organizations: [
          organization,
          ...current.organizations.filter((item) => item.id !== organization.id),
        ],
      }));
      return organization;
    },
    [accessToken, runBackendMutation],
  );

  const removeAttachment: StoreApi["removeAttachment"] = useCallback(
    (relationshipId) => {
      const relationship = state.attachmentRelationships.find((item) => item.id === relationshipId);
      if (!relationship)
        return Promise.reject(new Error("Document association is no longer available."));
      return runBackendMutation("Document unlinked", () =>
        unlinkDocumentAssociation(relationship.fileId, relationship.id, accessToken ?? ""),
      );
    },
    [accessToken, runBackendMutation, state.attachmentRelationships],
  );

  const deleteDocument: StoreApi["deleteDocument"] = useCallback(
    (documentId) =>
      runBackendMutation("Document archived", () => archiveDocument(documentId, accessToken ?? "")),
    [accessToken, runBackendMutation],
  );

  const createTeam: StoreApi["createTeam"] = useCallback(
    (name, description, idempotencyKey) =>
      runBackendMutation("Team created", async () => {
        const team = await apiRequest<BackendEntity>(
          "userTeam",
          "/api/v1/teams",
          accessToken ?? "",
          {
            method: "POST",
            headers: { "Idempotency-Key": idempotencyKey },
            body: { name, description },
          },
        );
        return {
          id: String(team.id),
          name: String(team.name || name),
          description: String(team.description || description),
        };
      }),
    [accessToken, runBackendMutation],
  );

  const updateTeam: StoreApi["updateTeam"] = useCallback(
    (id, patch) =>
      runBackendMutation("Team updated", () =>
        apiRequest("userTeam", `/api/v1/teams/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "PATCH",
          body: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
          },
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const deleteTeam: StoreApi["deleteTeam"] = useCallback(
    (id) =>
      runBackendMutation("Team archived", () =>
        apiRequest("userTeam", `/api/v1/teams/${encodeURIComponent(id)}`, accessToken ?? "", {
          method: "DELETE",
        }),
      ),
    [accessToken, runBackendMutation],
  );

  const addTeamMember: StoreApi["addTeamMember"] = useCallback(
    (teamId, userId) =>
      runBackendMutation("Team member added", async () => {
        const existing = await getAllPages<BackendEntity>(
          "userTeam",
          `/api/v1/teams/${encodeURIComponent(teamId)}/members`,
          accessToken ?? "",
        );
        if (existing.content.some((member) => String(member["userId"]) === userId)) return;
        await apiRequest(
          "userTeam",
          `/api/v1/teams/${encodeURIComponent(teamId)}/members`,
          accessToken ?? "",
          {
            method: "POST",
            headers: { "Idempotency-Key": newIdempotencyKey() },
            body: { userId },
          },
        );
      }),
    [accessToken, runBackendMutation],
  );

  const removeTeamMember: StoreApi["removeTeamMember"] = useCallback(
    (teamId, userId) =>
      runBackendMutation("Team member removed", () =>
        apiRequest(
          "userTeam",
          `/api/v1/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
          accessToken ?? "",
          { method: "DELETE" },
        ),
      ),
    [accessToken, runBackendMutation],
  );

  const value = useMemo<StoreApi>(
    () => ({
      ...state,
      ready,
      loadErrors,
      clearLoadErrors,
      reload,
      updateOrganizationStatus,
      updateOrganization,
      notify,
      clearToast,
      createWorkflow,
      updateWorkflow,
      deleteWorkflow,
      createCase,
      updateCase,
      deleteCase,
      toggleNode,
      addComment,
      approveRequest,
      requestApprovalChanges,
      createApproval,
      submitApprovalRequest,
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
      updateUser,
      createUser,
      createOrganization,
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
      loadErrors,
      clearLoadErrors,
      reload,
      updateOrganizationStatus,
      updateOrganization,
      notify,
      clearToast,
      createWorkflow,
      updateWorkflow,
      deleteWorkflow,
      createCase,
      updateCase,
      deleteCase,
      toggleNode,
      addComment,
      approveRequest,
      requestApprovalChanges,
      createApproval,
      submitApprovalRequest,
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
      updateUser,
      createUser,
      createOrganization,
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
