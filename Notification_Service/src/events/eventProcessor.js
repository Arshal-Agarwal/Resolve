const { z } = require("zod");

const uuid = z.string().uuid();
const sharedEnvelope = {
    eventId: uuid,
    eventType: z.string(),
    eventVersion: z.literal(1),
    tenantId: uuid,
    actorId: uuid.nullable().optional(),
    resourceType: z.enum(["CASE", "TASK", "APPROVAL"]),
    resourceId: uuid,
    timestamp: z.string().datetime({ offset: true }),
    metadata: z.record(z.unknown())
};
const metadataSchemas = {
    CaseAssigned: z.object({
        caseId: uuid,
        previousAssignee: uuid.nullable().optional(),
        newAssignee: uuid.nullable().optional(),
        assignedUserIds: z.array(uuid).optional(),
        assignedTeamIds: z.array(uuid).optional(),
        recipientUserIds: z.array(uuid).optional(),
        recipientTeamIds: z.array(uuid).optional()
    }).passthrough(),
    CaseStatusChanged: z.object({
        caseId: uuid,
        newStatus: z.enum(["OPEN", "ASSIGNED", "INVESTIGATION", "REVIEW", "APPROVED", "REJECTED", "RESOLVED", "REOPENED"]),
        recipientUserIds: z.array(uuid).optional(),
        recipientTeamIds: z.array(uuid).optional()
    }).passthrough(),
    CaseResolved: z.object({
        caseId: uuid,
        recipientUserIds: z.array(uuid).optional(),
        recipientTeamIds: z.array(uuid).optional()
    }).passthrough(),
    TaskCreated: z.object({
        taskId: uuid,
        caseId: uuid,
        assignedToUserId: uuid.nullable().optional(),
        assignedToTeamId: uuid.nullable().optional(),
        recipientUserIds: z.array(uuid).optional()
    }).passthrough(),
    ApprovalRequested: z.object({
        approvalId: uuid,
        caseId: uuid,
        approverId: uuid.nullable().optional(),
        requiredRole: uuid.optional(),
        requesterUserId: uuid.optional()
    }).passthrough(),
    ApprovalCompleted: z.object({
        approvalId: uuid,
        caseId: uuid,
        decision: z.enum(["APPROVED", "REJECTED", "EXPIRED"]),
        requesterUserId: uuid.optional()
    }).passthrough(),
    ApprovalChangesRequested: z.object({
        approvalId: uuid,
        caseId: uuid,
        recipientUserIds: z.array(uuid),
        feedbackText: z.string().optional()
    }).passthrough()
};
const topicToType = {
    "resolve.case.assigned": "CaseAssigned",
    "resolve.case.statuschanged": "CaseStatusChanged",
    "resolve.case.resolved": "CaseResolved",
    "resolve.task.created": "TaskCreated",
    "resolve.approval.requested": "ApprovalRequested",
    "resolve.approval.completed": "ApprovalCompleted",
    "resolve.approval.changes_requested": "ApprovalChangesRequested"
};
const expectedResourceType = {
    CaseAssigned: "CASE",
    CaseStatusChanged: "CASE",
    CaseResolved: "CASE",
    TaskCreated: "TASK",
    ApprovalRequested: "APPROVAL",
    ApprovalCompleted: "APPROVAL",
    ApprovalChangesRequested: "APPROVAL"
};
const presentation = {
    CaseAssigned: ["case_assigned", "Case assigned to you", (metadata) => `Case ${metadata.caseId} was assigned to you.`],
    CaseStatusChanged: ["case_rejected", "Case needs attention", (metadata) => `Case ${metadata.caseId} was rejected.`],
    CaseResolved: ["case_resolved", "Case resolved", (metadata) => `Case ${metadata.caseId} was resolved.`],
    TaskCreated: ["task_assigned", "Task assigned to you", (metadata) => `A task was assigned to you for case ${metadata.caseId}.`],
    ApprovalRequested: ["approval_requested", "Approval requested", (metadata) => `An approval was requested for case ${metadata.caseId}.`],
    ApprovalCompleted: ["approval_completed", "Approval decision recorded", (metadata) => `An approval for case ${metadata.caseId} was ${metadata.decision.toLowerCase()}.`],
    ApprovalChangesRequested: ["approval_changes_requested", "Changes requested for approval", (metadata) => `The approver requested changes for the approval on case ${metadata.caseId}.`]
};

class InvalidNotificationEventError extends Error {
    constructor(message) {
        super(message);
        this.name = "InvalidNotificationEventError";
    }
}

function validateNotificationEvent(topic, value) {
    let event;
    try {
        event = typeof value === "string" || Buffer.isBuffer(value)
            ? JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : value)
            : value;
    } catch {
        throw new InvalidNotificationEventError("Message is not valid JSON");
    }
    const expectedType = topicToType[topic];
    if (!expectedType || typeof event !== "object" || event === null || event.eventType !== expectedType) {
        throw new InvalidNotificationEventError("Message topic and event type do not match");
    }
    const parsed = z.object(sharedEnvelope).passthrough().safeParse(event);
    if (!parsed.success) throw new InvalidNotificationEventError("Event envelope is invalid");
    if (parsed.data.resourceType !== expectedResourceType[expectedType]) {
        throw new InvalidNotificationEventError("Event resource type is invalid");
    }
    const metadata = metadataSchemas[expectedType].safeParse(parsed.data.metadata);
    if (!metadata.success) throw new InvalidNotificationEventError("Event metadata is invalid");
    return { ...parsed.data, metadata: metadata.data };
}

function unique(values) {
    return [...new Set(values.filter((value) => typeof value === "string" && value.length > 0))];
}

function createNotificationEventProcessor({ repository, resolveRecipients }) {
    return {
        async process(topic, value, coordinates) {
            const event = validateNotificationEvent(topic, value);
            const [type, title, bodyFor] = presentation[event.eventType];
            const recipients = unique((await resolveRecipients(event))
                .filter((userId) => userId !== event.actorId));
            const notifications = recipients.map((userId) => ({
                userId,
                type,
                title,
                body: bodyFor(event.metadata)
            }));
            await repository.persistEvent(event, notifications, coordinates);
            return { event, recipientCount: unique(recipients).length };
        }
    };
}

module.exports = {
    InvalidNotificationEventError,
    createNotificationEventProcessor,
    validateNotificationEvent
};
