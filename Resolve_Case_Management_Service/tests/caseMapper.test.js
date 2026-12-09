const test = require("node:test");
const assert = require("node:assert/strict");
const {
    toUiStatus,
    toAuthorizationSnapshot,
    toCaseIntegrationContext
} = require("../src/cases/caseMapper");

function row(overrides = {}) {
    return {
        id: "33333333-3333-4333-8333-333333333333",
        tenant_id: "22222222-2222-4222-8222-222222222222",
        created_by: "11111111-1111-4111-8111-111111111111",
        owner_user_id: null,
        assigned_user_ids: [],
        assigned_team_ids: [],
        assigned_role_ids: [],
        related_user_ids: [],
        related_role_ids: [],
        lifecycle_state: "OPEN",
        blocked_at: null,
        ...overrides
    };
}

test("UI status projection preserves lifecycle precedence", () => {
    assert.equal(toUiStatus(row({ lifecycle_state: "RESOLVED", blocked_at: new Date() })), "resolved");
    assert.equal(toUiStatus(row({ lifecycle_state: "REJECTED" })), "blocked");
    assert.equal(toUiStatus(row({ lifecycle_state: "REVIEW" })), "in_review");
    assert.equal(toUiStatus(row({ lifecycle_state: "REOPENED" })), "open");
});

test("authorization snapshot contains tenant-derived relationship facts", () => {
    assert.equal(toAuthorizationSnapshot(row()).ownerUserId, null);
    const snapshot = toAuthorizationSnapshot(row({
        owner_user_id: "44444444-4444-4444-8444-444444444444",
        assigned_user_ids: ["55555555-5555-4555-8555-555555555555"]
    }));

    assert.deepEqual(snapshot, {
        resourceType: "case",
        resourceId: "33333333-3333-4333-8333-333333333333",
        organizationId: "22222222-2222-4222-8222-222222222222",
        creatorUserId: "11111111-1111-4111-8111-111111111111",
        ownerUserId: "44444444-4444-4444-8444-444444444444",
        assignedUserIds: ["55555555-5555-4555-8555-555555555555"],
        assignedTeamIds: [],
        assignedRoleIds: [],
        relatedUserIds: [],
        relatedRoleIds: []
    });
});

test("internal case integration context includes its assigned workflow", () => {
    assert.equal(toCaseIntegrationContext(row({ workflow_id: null })).workflowId, null);
    assert.equal(
        toCaseIntegrationContext(row({ workflow_id: "66666666-6666-4666-8666-666666666666" })).workflowId,
        "66666666-6666-4666-8666-666666666666"
    );
});
