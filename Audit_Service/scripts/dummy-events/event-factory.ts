import { randomUUID } from 'node:crypto';
import {
  auditEventTopics,
  type AuditEventType,
} from '../../src/modules/audit/audit-event.schema.js';

export interface DummyEvent {
  eventId: string;
  eventType: AuditEventType;
  eventVersion: number;
  tenantId: string;
  actorId: string | null;
  resourceType: 'ORGANIZATION' | 'USER' | 'TEAM' | 'CASE' | 'TASK' | 'DOCUMENT' | 'APPROVAL';
  resourceId: string;
  timestamp: string;
  metadata: Record<string, unknown>;
}

export interface DummyKafkaRecord {
  topic: string;
  key: string;
  value: string;
  event: DummyEvent;
}

export const dummyEventTypes = Object.keys(
  auditEventTopics,
) as AuditEventType[];

interface RelatedResources {
  tenantId: string;
  actorId: string;
  assigneeId: string;
  teamId: string;
  caseId: string;
  taskId: string;
  documentId: string;
  approvalId: string;
  roleId: string;
  workflowId: string;
  workflowInstanceId: string;
  stageId: string;
  nextStageId: string;
  operationId: string;
}

function createRelatedResources(): RelatedResources {
  return {
    tenantId: randomUUID(),
    actorId: randomUUID(),
    assigneeId: randomUUID(),
    teamId: randomUUID(),
    caseId: randomUUID(),
    taskId: randomUUID(),
    documentId: randomUUID(),
    approvalId: randomUUID(),
    roleId: randomUUID(),
    workflowId: randomUUID(),
    workflowInstanceId: randomUUID(),
    stageId: randomUUID(),
    nextStageId: randomUUID(),
    operationId: randomUUID(),
  };
}

function createEvent(
  eventType: AuditEventType,
  resources: RelatedResources,
  timestamp: string,
): DummyEvent {
  const common = {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    tenantId: resources.tenantId,
    actorId: eventType === 'TaskCreated' ? null : resources.actorId,
    timestamp,
  };

  switch (eventType) {
    case 'OrganizationCreated':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: { organizationId: resources.tenantId, name: 'Sample organization', slug: 'sample-organization' },
      };
    case 'OrganizationUpdated':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: { organizationId: resources.tenantId, changedFields: ['name'] },
      };
    case 'OrganizationStatusChanged':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: { organizationId: resources.tenantId, previousStatus: 'SUSPENDED', newStatus: 'ACTIVE' },
      };
    case 'OrganizationProvisioningFailed':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: { organizationId: resources.tenantId },
      };
    case 'OrganizationMembershipGranted':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: {
          organizationId: resources.tenantId,
          principalUserId: resources.actorId,
          profileUserId: resources.assigneeId,
        },
      };
    case 'OrganizationMembershipRevoked':
      return {
        ...common,
        resourceType: 'ORGANIZATION',
        resourceId: resources.tenantId,
        metadata: { organizationId: resources.tenantId, principalUserId: resources.actorId },
      };
    case 'UserCreated':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: { userId: resources.actorId, status: 'ACTIVE' },
      };
    case 'UserUpdated':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: { userId: resources.actorId, changedFields: ['fullName'] },
      };
    case 'UserStatusChanged':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: {
          userId: resources.actorId,
          previousStatus: 'ACTIVE',
          newStatus: 'INACTIVE',
        },
      };
    case 'UserInvitationRequested':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: { userId: resources.actorId, deliveryStatus: 'SENT' },
      };
    case 'UserRoleAssigned':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: {
          userId: resources.actorId,
          roleId: resources.roleId,
          isPrimary: true,
        },
      };
    case 'UserRoleRevoked':
      return {
        ...common,
        resourceType: 'USER',
        resourceId: resources.actorId,
        metadata: {
          userId: resources.actorId,
          roleId: resources.roleId,
          wasPrimary: true,
          promotedRoleId: null,
        },
      };
    case 'TeamCreated':
      return {
        ...common,
        resourceType: 'TEAM',
        resourceId: resources.teamId,
        metadata: { teamId: resources.teamId, name: 'Sample team' },
      };
    case 'TeamUpdated':
      return {
        ...common,
        resourceType: 'TEAM',
        resourceId: resources.teamId,
        metadata: { teamId: resources.teamId, changedFields: ['description'] },
      };
    case 'TeamArchived':
      return {
        ...common,
        resourceType: 'TEAM',
        resourceId: resources.teamId,
        metadata: { teamId: resources.teamId, name: 'Sample team', memberCount: 1 },
      };
    case 'TeamMemberAdded':
      return {
        ...common,
        resourceType: 'TEAM',
        resourceId: resources.teamId,
        metadata: { teamId: resources.teamId, userId: resources.actorId, isPrimary: true },
      };
    case 'TeamMemberRemoved':
      return {
        ...common,
        resourceType: 'TEAM',
        resourceId: resources.teamId,
        metadata: { teamId: resources.teamId, userId: resources.actorId, wasPrimary: true },
      };
    case 'CaseCreated':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId },
      };
    case 'CaseUpdated':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId, changedFields: ['title'] },
      };
    case 'CaseAssigned':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: {
          caseId: resources.caseId,
          previousAssignee: null,
          newAssignee: resources.assigneeId,
        },
      };
    case 'CaseStatusChanged':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: {
          caseId: resources.caseId,
          previousStatus: 'OPEN',
          newStatus: 'ASSIGNED',
        },
      };
    case 'CaseResolved':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId },
      };
    case 'CaseArchived':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId },
      };
    case 'CaseBlocked':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId },
      };
    case 'CaseUnblocked':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: { caseId: resources.caseId },
      };
    case 'WorkflowStageAdvanced':
      return {
        ...common,
        resourceType: 'CASE',
        resourceId: resources.caseId,
        metadata: {
          caseId: resources.caseId,
          workflowId: resources.workflowId,
          workflowInstanceId: resources.workflowInstanceId,
          workflowVersion: 1,
          fromStageId: resources.stageId,
          toStageId: resources.nextStageId,
          operationId: resources.operationId,
          completed: false,
          convictionNote: 'Sample stage advancement',
        },
      };
    case 'TaskCreated':
      return {
        ...common,
        resourceType: 'TASK',
        resourceId: resources.taskId,
        metadata: {
          taskId: resources.taskId,
          caseId: resources.caseId,
          assignedToUserId: resources.assigneeId,
          assignedToTeamId: resources.teamId,
        },
      };
    case 'TaskCompleted':
      return {
        ...common,
        resourceType: 'TASK',
        resourceId: resources.taskId,
        metadata: {
          taskId: resources.taskId,
          caseId: resources.caseId,
          completedAt: timestamp,
        },
      };
    case 'DocumentUploaded':
      return {
        ...common,
        resourceType: 'DOCUMENT',
        resourceId: resources.documentId,
        metadata: {
          documentId: resources.documentId,
          caseId: resources.caseId,
          storageKey: `documents/${resources.tenantId}/${resources.caseId}/${resources.documentId}/sample.pdf`,
        },
      };
    case 'DocumentScanned':
      return {
        ...common,
        resourceType: 'DOCUMENT',
        resourceId: resources.documentId,
        metadata: {
          documentId: resources.documentId,
          caseId: resources.caseId,
          versionNumber: 1,
          checksum: 'a'.repeat(64),
          scanStatus: 'CLEAN',
          scanResult: { signatures: [] },
        },
      };
    case 'ApprovalRequested':
      return {
        ...common,
        resourceType: 'APPROVAL',
        resourceId: resources.approvalId,
        metadata: {
          approvalId: resources.approvalId,
          caseId: resources.caseId,
          approverId: resources.assigneeId,
        },
      };
    case 'ApprovalCompleted':
      return {
        ...common,
        resourceType: 'APPROVAL',
        resourceId: resources.approvalId,
        metadata: {
          approvalId: resources.approvalId,
          caseId: resources.caseId,
          decision: 'APPROVED',
        },
      };
  }
}

export function createDummyEvents(
  count: number,
  eventType?: AuditEventType,
): DummyKafkaRecord[] {
  if (!Number.isInteger(count) || count < 1 || count > 100_000) {
    throw new Error('Event count must be an integer between 1 and 100000');
  }

  const relatedByGroup = new Map<number, RelatedResources>();
  return Array.from({ length: count }, (_, index) => {
    const type = eventType ?? dummyEventTypes[index % dummyEventTypes.length]!;
    const relatedGroup = eventType
      ? index
      : Math.floor(index / dummyEventTypes.length);
    const resources =
      relatedByGroup.get(relatedGroup) ?? createRelatedResources();
    relatedByGroup.set(relatedGroup, resources);
    const timestamp = new Date(Date.now() + index).toISOString();
    const event = createEvent(type, resources, timestamp);

    return {
      topic: auditEventTopics[type],
      key: event.resourceId,
      value: JSON.stringify(event),
      event,
    };
  });
}

export function createDuplicateEvents(
  eventType: AuditEventType,
  count: number,
): DummyKafkaRecord[] {
  if (!Number.isInteger(count) || count < 2 || count > 100_000) {
    throw new Error('Duplicate count must be an integer between 2 and 100000');
  }
  const [record] = createDummyEvents(1, eventType);
  if (!record) throw new Error('Failed to generate duplicate event');
  return Array.from({ length: count }, () => ({ ...record }));
}

export function createInvalidEvent(
  scenario: 'invalid-json' | 'invalid-envelope' | 'unsupported-version',
  eventType: AuditEventType = 'CaseCreated',
): DummyKafkaRecord {
  const [record] = createDummyEvents(1, eventType);
  if (!record) throw new Error('Failed to generate invalid test event');

  if (scenario === 'invalid-json') {
    return { ...record, value: '{"eventId":' };
  }

  const event = { ...record.event };
  if (scenario === 'invalid-envelope') {
    const invalidEvent: Record<string, unknown> = { ...event };
    delete invalidEvent.resourceId;
    return { ...record, value: JSON.stringify(invalidEvent) };
  }
  event.eventVersion = 2;
  return { ...record, event, value: JSON.stringify(event) };
}
