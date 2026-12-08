const test = require("node:test");
const assert = require("node:assert/strict");
const {
    assertValidTransition,
    transitionPermission,
    requiresWorkflowGate
} = require("../src/cases/caseLifecycle");

function record(overrides = {}) {
    return {
        lifecycle_state: "OPEN",
        blocked_at: null,
        version: 3,
        assigned_user_ids: [],
        assigned_team_ids: [],
        assigned_role_ids: [],
        ...overrides
    };
}

test("OPEN cannot enter ASSIGNED without an active assignment", () => {
    assert.throws(
        () => assertValidTransition(record(), "ASSIGNED"),
        { status: 409, code: "CASE_ASSIGNMENT_REQUIRED" }
    );
    assert.doesNotThrow(() => assertValidTransition(
        record({ assigned_user_ids: ["11111111-1111-4111-8111-111111111111"] }),
        "ASSIGNED"
    ));
});

test("lifecycle transitions reject blocked cases and invalid edges", () => {
    assert.throws(
        () => assertValidTransition(record({ blocked_at: new Date() }), "ASSIGNED"),
        { status: 409, code: "CASE_BLOCKED" }
    );
    assert.throws(
        () => assertValidTransition(record({ lifecycle_state: "OPEN" }), "REVIEW"),
        { status: 409, code: "CASE_INVALID_TRANSITION" }
    );
});

test("approval, reopening, and workflow-gated stages use canonical permissions", () => {
    assert.equal(transitionPermission("APPROVED"), "APPROVAL_APPROVE");
    assert.equal(transitionPermission("REJECTED"), "APPROVAL_REJECT");
    assert.equal(transitionPermission("REOPENED"), "CASE_REOPEN");
    assert.equal(transitionPermission("ASSIGNED"), "CASE_ASSIGN");
    assert.equal(requiresWorkflowGate("REVIEW"), true);
    assert.equal(requiresWorkflowGate("INVESTIGATION"), false);
});
