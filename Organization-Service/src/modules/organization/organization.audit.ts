import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';

export interface OrganizationAuditContext {
  actorId: string;
  requestId?: string;
  traceId?: string;
}

const eventTopics = {
  OrganizationCreated: 'resolve.organization.created',
  OrganizationUpdated: 'resolve.organization.updated',
  OrganizationStatusChanged: 'resolve.organization.statuschanged',
  OrganizationProvisioningFailed: 'resolve.organization.provisioningfailed',
  OrganizationMembershipGranted: 'resolve.organization.membershipgranted',
  OrganizationMembershipRevoked: 'resolve.organization.membershiprevoked',
} as const;

type OrganizationEventType = keyof typeof eventTopics;

export async function enqueueOrganizationAuditEvent(
  transaction: Prisma.TransactionClient,
  input: {
    organizationId: string;
    actorId: string;
    resourceId: string;
    eventType: OrganizationEventType;
    metadata: Prisma.InputJsonObject;
    requestId?: string;
    traceId?: string;
  },
): Promise<void> {
  const payload: Prisma.InputJsonObject = {
    eventId: randomUUID(),
    eventType: input.eventType,
    eventVersion: 1,
    tenantId: input.organizationId,
    actorId: input.actorId,
    resourceType: 'ORGANIZATION',
    resourceId: input.resourceId,
    timestamp: new Date().toISOString(),
    ...(input.requestId ? { requestId: input.requestId } : {}),
    ...(input.traceId ? { traceId: input.traceId } : {}),
    metadata: input.metadata,
  };
  await transaction.auditOutbox.create({
    data: {
      organizationId: input.organizationId,
      topic: eventTopics[input.eventType],
      aggregateType: 'ORGANIZATION',
      aggregateId: input.resourceId,
      eventType: input.eventType,
      payload,
    },
  });
}
