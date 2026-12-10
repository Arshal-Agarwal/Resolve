const test = require("node:test");
const assert = require("node:assert/strict");
const validation = require("../src/runtime/runtime.validation");

const uuidA = "11111111-1111-4111-8111-111111111111";
const uuidB = "22222222-2222-4222-8222-222222222222";
const uuidC = "33333333-3333-4333-8333-333333333333";

function parseBody(middleware, body, params = {}) {
    const req = { body, params };
    return new Promise((resolve, reject) => {
        middleware(req, {}, (error) => error ? reject(error) : resolve(req.validatedBody));
    });
}

function parseQuery(middleware, query) {
    const req = { query };
    return new Promise((resolve, reject) => {
        middleware(req, {}, (error) => error ? reject(error) : resolve(req.validatedQuery));
    });
}

test("global task search requires a bounded non-trivial query", async () => {
    const parsed = await parseQuery(validation.validateTaskSearchQuery, { q: "review", size: "10" });
    assert.deepEqual(parsed, { q: "review", page: 0, size: 10 });
    await assert.rejects(
        parseQuery(validation.validateTaskSearchQuery, { q: "x" }),
        { code: "TASK_VALIDATION_ERROR" }
    );
});

test("assigned task list accepts only paging and status filters", async () => {
    const parsed = await parseQuery(validation.validateAssignedTaskQuery, { size: "10" });
    assert.deepEqual(parsed, { page: 0, size: 10 });
    await assert.rejects(
        parseQuery(validation.validateAssignedTaskQuery, { caseId: uuidA }),
        { code: "TASK_VALIDATION_ERROR" }
    );
});

test("runtime task validation requires a case and a complete stage link for gated tasks", async () => {
    await assert.rejects(parseBody(validation.validateCreateTask, {
        caseId: uuidA,
        title: "Required review",
        requiredForStage: true
    }), { code: "TASK_VALIDATION_ERROR" });

    await assert.rejects(parseBody(validation.validateCreateTask, {
        caseId: uuidA,
        title: "Unpaired workflow link",
        workflowInstanceId: uuidB
    }), { code: "TASK_VALIDATION_ERROR" });
});

test("case-nested task creation infers the case ID from the route", async () => {
    const parsed = await parseBody(validation.validateCreateTask, {
        title: "Nested task"
    }, { caseId: uuidA });

    assert.equal(parsed.caseId, uuidA);
    assert.equal(parsed.title, "Nested task");
});

test("runtime task assignments are limited to one user or team", async () => {
    await assert.rejects(parseBody(validation.validateCreateTask, {
        caseId: uuidA,
        title: "Dual assignment",
        assigneeUserId: uuidB,
        assigneeTeamId: uuidC
    }), { code: "TASK_VALIDATION_ERROR" });

    const parsed = await parseBody(validation.validateCreateTask, {
        caseId: uuidA,
        title: "Team assignment",
        assigneeTeamId: uuidC
    });
    assert.equal(parsed.assigneeTeamId, uuidC);
    assert.equal(parsed.assigneeUserId, null);
});

test("workflow instance validation accepts per-approval reasons and rejects invalid node IDs", async () => {
    const parsed = await parseBody(validation.validateCreateInstance, {
        workflowId: uuidA,
        approvalReasons: { [uuidB]: "Review the evidence" }
    });
    assert.equal(parsed.approvalReasons[uuidB], "Review the evidence");
    await assert.rejects(parseBody(validation.validateCreateInstance, {
        workflowId: uuidA,
        approvalReasons: { invalid: "Review the evidence" }
    }), { code: "TASK_VALIDATION_ERROR" });
});

test("workflow instance creation requires a bounded idempotency key", async () => {
    const invoke = (key) => {
        const req = {
            idempotencyKey: undefined,
            get(name) {
                return name.toLowerCase() === "idempotency-key" ? key : undefined;
            }
        };
        return new Promise((resolve, reject) => {
            validation.validateIdempotencyKey(req, {}, (error) => error ? reject(error) : resolve(req));
        });
    };

    assert.equal((await invoke("workflow-instance-1")).idempotencyKey, "workflow-instance-1");
    for (const key of [undefined, " ", "x".repeat(256)]) {
        await assert.rejects(invoke(key), { code: "IDEMPOTENCY_KEY_REQUIRED" });
    }
});

test("dependency graph checks reject cycles and permit acyclic dependencies", () => {
    const edges = [
        { task_id: uuidA, depends_on_task_id: uuidB },
        { task_id: uuidB, depends_on_task_id: uuidC }
    ];

    assert.equal(validation.wouldCreateDependencyCycle(uuidC, [uuidA], edges), true);
    assert.equal(validation.wouldCreateDependencyCycle(uuidA, [uuidC], edges), false);
});
