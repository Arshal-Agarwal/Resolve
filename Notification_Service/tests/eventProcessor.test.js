const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
    createNotificationEventProcessor,
    validateNotificationEvent
} = require("../src/events/eventProcessor");

const tenantId = "11111111-1111-4111-8111-111111111111";
const actorId = "22222222-2222-4222-8222-222222222222";
const assigneeId = "33333333-3333-4333-8333-333333333333";
const caseId = "44444444-4444-4444-8444-444444444444";
const event = {
    eventId: "55555555-5555-4555-8555-555555555555",
    eventType: "CaseAssigned",
    eventVersion: 1,
    tenantId,
    actorId,
    resourceType: "CASE",
    resourceId: caseId,
    timestamp: "2026-03-01T10:00:00.000Z",
    metadata: { caseId, newAssignee: assigneeId }
};

test("validates topic-to-event binding and envelope", () => {
    assert.equal(
        validateNotificationEvent("resolve.case.assigned", JSON.stringify(event)).eventId,
        event.eventId
    );
    assert.throws(() => validateNotificationEvent("resolve.case.resolved", event));
});

test("persists one notification per resolved recipient and excludes the actor", async () => {
    let persisted;
    const processor = createNotificationEventProcessor({
        repository: {
            async persistEvent(...args) {
                persisted = args;
            }
        },
        async resolveRecipients() {
            return [assigneeId, actorId, assigneeId];
        }
    });
    await processor.process("resolve.case.assigned", JSON.stringify(event), {
        topic: "resolve.case.assigned",
        partition: 0,
        offset: "5"
    });
    assert.equal(persisted[1].length, 1);
    assert.equal(persisted[1][0].userId, assigneeId);
    assert.equal(persisted[1][0].type, "case_assigned");
});

test("does not create rejected-case notifications for other statuses", async () => {
    const rejected = {
        ...event,
        eventType: "CaseStatusChanged",
        metadata: { caseId, newStatus: "OPEN", recipientUserIds: [assigneeId] }
    };
    let persisted;
    const processor = createNotificationEventProcessor({
        repository: { async persistEvent(_event, notifications) { persisted = notifications; } },
        async resolveRecipients(value) {
            return value.metadata.newStatus === "REJECTED" ? value.metadata.recipientUserIds : [];
        }
    });
    await processor.process("resolve.case.statuschanged", JSON.stringify(rejected), {
        topic: "resolve.case.statuschanged",
        partition: 1,
        offset: "9"
    });
    assert.deepEqual(persisted, []);
});

test("validates and notifies submitters when approval changes are requested", async () => {
    const changesRequested = {
        ...event,
        eventType: "ApprovalChangesRequested",
        resourceType: "APPROVAL",
        resourceId: "66666666-6666-4666-8666-666666666666",
        metadata: {
            approvalId: "66666666-6666-4666-8666-666666666666",
            caseId,
            recipientUserIds: [assigneeId],
            feedbackText: "Please attach the updated report."
        }
    };
    let persisted;
    const processor = createNotificationEventProcessor({
        repository: { async persistEvent(_event, notifications) { persisted = notifications; } },
        async resolveRecipients(value) {
            return value.metadata.recipientUserIds;
        }
    });
    await processor.process("resolve.approval.changes_requested", JSON.stringify(changesRequested), {
        topic: "resolve.approval.changes_requested",
        partition: 0,
        offset: "8"
    });
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].userId, assigneeId);
    assert.equal(persisted[0].type, "approval_changes_requested");
});
