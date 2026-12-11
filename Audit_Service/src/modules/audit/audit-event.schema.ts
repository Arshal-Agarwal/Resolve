import { z } from "zod";

const uuid = z.string().uuid();
const nullableUuid = uuid.nullable();
const status = z.enum([
  "OPEN",
  "ASSIGNED",
  "INVESTIGATION",
  "REVIEW",
  "APPROVED",
  "REJECTED",
  "RESOLVED",
  "REOPENED",
]);

const metadataSchemas = {
  OrganizationCreated: z.object({
    organizationId: uuid,
    name: z.string(),
    slug: z.string(),
  }),
  OrganizationUpdated: z.object({
    organizationId: uuid,
    changedFields: z.array(z.enum(["name", "slug"])).min(1),
  }),
  OrganizationStatusChanged: z.object({
    organizationId: uuid,
    previousStatus: z.enum(["ACTIVE", "SUSPENDED"]),
    newStatus: z.enum(["ACTIVE", "SUSPENDED"]),
  }),
  OrganizationProvisioningFailed: z.object({ organizationId: uuid }),
  OrganizationMembershipGranted: z.object({
    organizationId: uuid,
    principalUserId: uuid,
    profileUserId: uuid,
  }),
  OrganizationMembershipRevoked: z.object({
    organizationId: uuid,
    principalUserId: uuid,
  }),
  UserCreated: z.object({
    userId: uuid,
    status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  }),
  UserUpdated: z.object({
    userId: uuid,
    changedFields: z.array(z.enum(["email", "username", "fullName"])).min(1),
  }),
  UserStatusChanged: z.object({
    userId: uuid,
    previousStatus: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
    newStatus: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  }),
  UserInvitationRequested: z.object({
    userId: uuid,
    deliveryStatus: z.string().min(1),
  }),
  UserRoleAssigned: z.object({
    userId: uuid,
    roleId: uuid,
    isPrimary: z.boolean(),
  }),
  UserRoleRevoked: z.object({
    userId: uuid,
    roleId: uuid,
    wasPrimary: z.boolean(),
    promotedRoleId: nullableUuid,
  }),
  TeamCreated: z.object({
    teamId: uuid,
    name: z.string(),
  }),
  TeamUpdated: z.object({
    teamId: uuid,
    changedFields: z.array(z.enum(["name", "description"])).min(1),
  }),
  TeamArchived: z.object({
    teamId: uuid,
    name: z.string(),
    memberCount: z.number().int().nonnegative(),
  }),
  TeamMemberAdded: z.object({
    teamId: uuid,
    userId: uuid,
    isPrimary: z.boolean(),
  }),
  TeamMemberRemoved: z.object({
    teamId: uuid,
    userId: uuid,
    wasPrimary: z.boolean(),
  }),
  CaseCreated: z.object({
    caseId: uuid,
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseUpdated: z.object({
    caseId: uuid,
    changedFields: z.array(z.string().min(1)).min(1),
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseAssigned: z.object({
    caseId: uuid,
    previousAssignee: nullableUuid.optional(),
    newAssignee: nullableUuid.optional(),
    assignedUserIds: z.array(uuid).optional(),
    assignedTeamIds: z.array(uuid).optional(),
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseStatusChanged: z.object({
    caseId: uuid,
    previousStatus: status.nullable().optional(),
    newStatus: status,
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseResolved: z.object({
    caseId: uuid,
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseArchived: z.object({ caseId: uuid }),
  CaseBlocked: z.object({
    caseId: uuid,
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  CaseUnblocked: z.object({
    caseId: uuid,
    recipientUserIds: z.array(uuid).optional(),
    recipientTeamIds: z.array(uuid).optional(),
  }),
  WorkflowStageAdvanced: z.object({
    caseId: uuid,
    workflowId: uuid,
    workflowInstanceId: uuid,
    workflowVersion: z.number().int().positive(),
    fromStageId: uuid,
    toStageId: uuid,
    operationId: uuid,
    completed: z.boolean(),
    convictionNote: z.string().min(1).max(4000),
  }),
  TaskCreated: z.object({
    taskId: uuid,
    caseId: uuid,
    assignedToUserId: nullableUuid.optional(),
    assignedToTeamId: nullableUuid.optional(),
    recipientUserIds: z.array(uuid).optional(),
  }),
  TaskCompleted: z.object({
    taskId: uuid,
    caseId: uuid,
    completedAt: z.string().datetime({ offset: true }),
    recipientUserIds: z.array(uuid).optional(),
  }),
  DocumentUploaded: z.object({
    documentId: uuid,
    caseId: uuid.optional(),
    association: z.object({
      resourceType: z.enum(["document", "case", "case_task", "workflow_task", "workflow", "approval"]),
      resourceId: uuid,
    }).optional(),
    checksum: z.string().optional(),
    storageKey: z.string(),
  }),
  ApprovalRequested: z.object({
    approvalId: uuid,
    caseId: uuid,
    approverId: nullableUuid.optional(),
    requiredRole: uuid.optional(),
    requesterUserId: uuid.optional(),
    reason: z.string().optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  }),
  ApprovalCompleted: z.object({
    approvalId: uuid,
    caseId: uuid,
    decision: z.enum(["APPROVED", "REJECTED", "EXPIRED"]),
    requesterUserId: uuid.optional(),
    approverId: nullableUuid.optional(),
    requiredRole: uuid.optional(),
  }),
  ApprovalChangesRequested: z.object({
    approvalId: uuid,
    caseId: uuid,
    recipientUserIds: z.array(uuid),
    feedbackText: z.string().optional(),
  }),
  DocumentScanned: z.object({
    documentId: uuid,
    caseId: uuid.optional(),
    versionNumber: z.number().int().positive().optional(),
    checksum: z.string().optional(),
    scanStatus: z.enum(["CLEAN", "INFECTED", "FAILED"]),
    scanResult: z.object({
      signatures: z.array(z.string()),
    }).optional(),
  }),
} as const;

export type AuditEventType = keyof typeof metadataSchemas;

export const auditEventTopics = {
  OrganizationCreated: "resolve.organization.created",
  OrganizationUpdated: "resolve.organization.updated",
  OrganizationStatusChanged: "resolve.organization.statuschanged",
  OrganizationProvisioningFailed: "resolve.organization.provisioningfailed",
  OrganizationMembershipGranted: "resolve.organization.membershipgranted",
  OrganizationMembershipRevoked: "resolve.organization.membershiprevoked",
  UserCreated: "resolve.user.created",
  UserUpdated: "resolve.user.updated",
  UserStatusChanged: "resolve.user.statuschanged",
  UserInvitationRequested: "resolve.user.invitationrequested",
  UserRoleAssigned: "resolve.user.roleassigned",
  UserRoleRevoked: "resolve.user.rolerevoked",
  TeamCreated: "resolve.team.created",
  TeamUpdated: "resolve.team.updated",
  TeamArchived: "resolve.team.archived",
  TeamMemberAdded: "resolve.team.memberadded",
  TeamMemberRemoved: "resolve.team.memberremoved",
  CaseCreated: "resolve.case.created",
  CaseUpdated: "resolve.case.updated",
  CaseAssigned: "resolve.case.assigned",
  CaseStatusChanged: "resolve.case.statuschanged",
  CaseResolved: "resolve.case.resolved",
  CaseArchived: "resolve.case.archived",
  CaseBlocked: "resolve.case.blocked",
  CaseUnblocked: "resolve.case.unblocked",
  WorkflowStageAdvanced: "resolve.workflow.stageadvanced",
  TaskCreated: "resolve.task.created",
  TaskCompleted: "resolve.task.completed",
  DocumentUploaded: "resolve.document.uploaded",
  DocumentScanned: "resolve.document.scanned",
  ApprovalRequested: "resolve.approval.requested",
  ApprovalCompleted: "resolve.approval.completed",
  ApprovalChangesRequested: "resolve.approval.changes_requested",
} as const satisfies Record<AuditEventType, string>;

export const auditKafkaTopics = Object.values(auditEventTopics);

const expectedResourceTypes: Record<AuditEventType, string> = {
  OrganizationCreated: "ORGANIZATION",
  OrganizationUpdated: "ORGANIZATION",
  OrganizationStatusChanged: "ORGANIZATION",
  OrganizationProvisioningFailed: "ORGANIZATION",
  OrganizationMembershipGranted: "ORGANIZATION",
  OrganizationMembershipRevoked: "ORGANIZATION",
  UserCreated: "USER",
  UserUpdated: "USER",
  UserStatusChanged: "USER",
  UserInvitationRequested: "USER",
  UserRoleAssigned: "USER",
  UserRoleRevoked: "USER",
  TeamCreated: "TEAM",
  TeamUpdated: "TEAM",
  TeamArchived: "TEAM",
  TeamMemberAdded: "TEAM",
  TeamMemberRemoved: "TEAM",
  CaseCreated: "CASE",
  CaseUpdated: "CASE",
  CaseAssigned: "CASE",
  CaseStatusChanged: "CASE",
  CaseResolved: "CASE",
  CaseArchived: "CASE",
  CaseBlocked: "CASE",
  CaseUnblocked: "CASE",
  WorkflowStageAdvanced: "CASE",
  TaskCreated: "TASK",
  TaskCompleted: "TASK",
  DocumentUploaded: "DOCUMENT",
  DocumentScanned: "DOCUMENT",
  ApprovalRequested: "APPROVAL",
  ApprovalCompleted: "APPROVAL",
  ApprovalChangesRequested: "APPROVAL",
};

const envelopeSchema = z
  .object({
    eventId: uuid,
    eventType: z.string().min(1),
    eventVersion: z.number().int().positive(),
    tenantId: uuid,
    actorId: nullableUuid.optional(),
    resourceType: z.enum(["ORGANIZATION", "USER", "TEAM", "CASE", "TASK", "DOCUMENT", "APPROVAL"]),
    resourceId: uuid,
    timestamp: z.string().datetime({ offset: true }),
    metadata: z.record(z.unknown()),
  })
  .passthrough();

export type ValidatedAuditEvent = z.infer<typeof envelopeSchema> & {
  eventType: AuditEventType;
  eventVersion: 1;
};

export class InvalidAuditEventError extends Error {
  constructor(
    readonly reason:
      | "INVALID_JSON"
      | "INVALID_ENVELOPE"
      | "UNKNOWN_EVENT_TYPE"
      | "TOPIC_EVENT_TYPE_MISMATCH"
      | "UNSUPPORTED_EVENT_VERSION"
      | "RESOURCE_TYPE_MISMATCH"
      | "INVALID_METADATA",
    message: string,
  ) {
    super(message);
    this.name = "InvalidAuditEventError";
  }
}

export function parseJsonEvent(value: Buffer | string | null): unknown {
  try {
    if (value === null) {
      throw new Error("Empty Kafka message");
    }
    return JSON.parse(
      typeof value === "string" ? value : value.toString("utf8"),
    ) as unknown;
  } catch {
    throw new InvalidAuditEventError(
      "INVALID_JSON",
      "Message value is not valid JSON",
    );
  }
}

export function validateAuditEvent(
  topic: string,
  value: unknown,
): ValidatedAuditEvent {
  const envelope = envelopeSchema.safeParse(value);
  if (!envelope.success) {
    throw new InvalidAuditEventError(
      "INVALID_ENVELOPE",
      envelope.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  }

  const eventType = envelope.data.eventType as AuditEventType;
  const expectedTopic = auditEventTopics[eventType];
  if (!expectedTopic) {
    throw new InvalidAuditEventError(
      "UNKNOWN_EVENT_TYPE",
      `Unsupported event type: ${envelope.data.eventType}`,
    );
  }
  if (topic !== expectedTopic) {
    throw new InvalidAuditEventError(
      "TOPIC_EVENT_TYPE_MISMATCH",
      `Event type ${eventType} is not valid on topic ${topic}`,
    );
  }
  if (envelope.data.eventVersion !== 1) {
    throw new InvalidAuditEventError(
      "UNSUPPORTED_EVENT_VERSION",
      `Unsupported ${eventType} version: ${envelope.data.eventVersion}`,
    );
  }
  if (envelope.data.resourceType !== expectedResourceTypes[eventType]) {
    throw new InvalidAuditEventError(
      "RESOURCE_TYPE_MISMATCH",
      `Resource type does not match ${eventType}`,
    );
  }

  const metadata = metadataSchemas[eventType].safeParse(envelope.data.metadata);
  if (!metadata.success) {
    throw new InvalidAuditEventError(
      "INVALID_METADATA",
      metadata.error.issues
        .map((issue) => `metadata.${issue.path.join(".")}: ${issue.message}`)
        .join("; "),
    );
  }

  return envelope.data as ValidatedAuditEvent;
}

export function extractEventId(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("eventId" in value))
    return null;
  const result = uuid.safeParse(value.eventId);
  return result.success ? result.data : null;
}

export function getAuditEventTypes(): AuditEventType[] {
  return Object.keys(auditEventTopics) as AuditEventType[];
}
