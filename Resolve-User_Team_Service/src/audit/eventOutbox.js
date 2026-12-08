const { randomUUID } = require('node:crypto');

const EVENT_TOPICS = {
  UserCreated: 'resolve.user.created',
  UserUpdated: 'resolve.user.updated',
  UserStatusChanged: 'resolve.user.statuschanged',
  UserInvitationRequested: 'resolve.user.invitationrequested',
  TeamCreated: 'resolve.team.created',
  TeamUpdated: 'resolve.team.updated',
  TeamArchived: 'resolve.team.archived',
  TeamMemberAdded: 'resolve.team.memberadded',
  TeamMemberRemoved: 'resolve.team.memberremoved',
};

async function enqueueAuditEvent(client, {
  organizationId,
  actorId,
  resourceType,
  resourceId,
  eventType,
  metadata,
  requestId,
  traceId,
}) {
  const topic = EVENT_TOPICS[eventType];
  if (!topic) throw new Error(`Unsupported User & Team audit event: ${eventType}`);

  const payload = {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    tenantId: organizationId,
    actorId: actorId || null,
    resourceType,
    resourceId,
    timestamp: new Date().toISOString(),
    requestId,
    traceId,
    metadata,
  };
  await client.query(
    `INSERT INTO audit_outbox
       (organization_id, topic, aggregate_type, aggregate_id, event_type, payload)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [organizationId, topic, resourceType, resourceId, eventType, payload],
  );
}

module.exports = { EVENT_TOPICS, enqueueAuditEvent };
