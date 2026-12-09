const test = require("node:test");
const assert = require("node:assert/strict");
const {
    validateNodeConfig,
    validateNodeTree
} = require("../src/workflows/validation");

const stageId = "11111111-1111-4111-8111-111111111111";
const firstId = "22222222-2222-4222-8222-222222222222";
const secondId = "33333333-3333-4333-8333-333333333333";

test("nested task and approval templates are accepted with typed configuration", () => {
    const nodes = [
        {
            id: firstId,
            stageId,
            parentId: null,
            kind: "task",
            config: validateNodeConfig("task", { required: true, priority: "high" })
        },
        {
            id: secondId,
            stageId,
            parentId: firstId,
            kind: "approval",
            config: validateNodeConfig("approval", {
                approver: { type: "role", id: "workflow-manager" }
            })
        }
    ];

    assert.doesNotThrow(() => validateNodeTree(nodes));
    assert.equal(nodes[0].config.required, true);
    assert.equal(nodes[1].config.reasonRequired, true);
});

test("parent IDs must identify an existing node in the same stage", () => {
    assert.throws(() => validateNodeTree([{
        id: firstId,
        stageId,
        parentId: secondId,
        kind: "task"
    }]), { code: "WORKFLOW_INVALID_PARENT" });

    assert.throws(() => validateNodeTree([
        { id: firstId, stageId, parentId: null, kind: "task" },
        { id: secondId, stageId: "44444444-4444-4444-8444-444444444444", parentId: firstId, kind: "approval" }
    ]), { code: "WORKFLOW_INVALID_PARENT" });
});

test("parent reassignments that make a cycle are rejected", () => {
    assert.throws(() => validateNodeTree([
        { id: firstId, stageId, parentId: secondId, kind: "task" },
        { id: secondId, stageId, parentId: firstId, kind: "approval" }
    ]), { code: "WORKFLOW_NODE_CYCLE" });
});

test("node configurations reject fields that do not belong to their node kind", () => {
    assert.throws(
        () => validateNodeConfig("task", { expiresInHours: 24 }),
        { code: "WORKFLOW_VALIDATION_ERROR" }
    );
    assert.throws(
        () => validateNodeConfig("approval", { priority: "high" }),
        { code: "WORKFLOW_VALIDATION_ERROR" }
    );
    assert.throws(
        () => validateNodeConfig("approval", { approver: { type: "user", id: "not-a-uuid" } }),
        { code: "WORKFLOW_VALIDATION_ERROR" }
    );
});
