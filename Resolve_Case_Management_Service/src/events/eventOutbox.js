const { randomUUID } = require("node:crypto");

const EVENT_TOPICS = {
    CaseCreated: "resolve.case.created",
    CaseUpdated: "resolve.case.updated",
    CaseAssigned: "resolve.case.assigned",
    CaseStatusChanged: "resolve.case.statuschanged",
    CaseResolved: "resolve.case.resolved",
    CaseArchived: "resolve.case.archived",
    CaseBlocked: "resolve.case.blocked",
    CaseUnblocked: "resolve.case.unblocked"
};

async function enqueueCaseEvent(client, {
    tenantId, actorId, caseId, eventType, metadata, requestId, traceId
}) {
    const topic = EVENT_TOPICS[eventType];
    if (!topic) throw new Error(`Unsupported Case Management event: ${eventType}`);

    const payload = {
        eventId: randomUUID(),
        eventType,
        eventVersion: 1,
        tenantId,
        actorId: actorId || null,
        resourceType: "CASE",
        resourceId: caseId,
        timestamp: new Date().toISOString(),
        ...(requestId ? { requestId } : {}),
        ...(traceId ? { traceId } : {}),
        metadata
    };

    await client.query(
        `INSERT INTO case_event_outbox
            (event_id, tenant_id, topic, aggregate_type, aggregate_id, event_type, payload)
         VALUES ($1, $2, $3, 'CASE', $4, $5, $6::jsonb)`,
        [payload.eventId, tenantId, topic, caseId, eventType, JSON.stringify(payload)]
    );
}

module.exports = { EVENT_TOPICS, enqueueCaseEvent };
