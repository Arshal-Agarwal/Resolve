const test = require("node:test");
const assert = require("node:assert/strict");
const {
    validateCaseId,
    validateStageAdvance,
    validateLifecycleEligibility
} = require("../src/runtime/progression.validation");

const caseId = "11111111-1111-4111-8111-111111111111";
const workflowId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const operationId = "44444444-4444-4444-8444-444444444444";

function runMiddleware(middleware, req) {
    return new Promise((resolve, reject) => {
        middleware(req, {}, (error) => error ? reject(error) : resolve(req));
    });
}

function request(overrides = {}) {
    return {
        params: { caseId },
        body: {
            operationId,
            workflowId,
            caseId,
            organizationId: "55555555-5555-4555-8555-555555555555",
            requestedBy: userId,
            expectedCaseVersion: 4,
            convictionNote: "Reviewed the stage evidence"
        },
        get(name) {
            return name.toLowerCase() === "idempotency-key" ? "operation-key" : undefined;
        },
        ...overrides
    };
}

test("internal stage-advance requests require a matching case and idempotency key", async () => {
    const req = request();
    await runMiddleware(validateCaseId, req);
    await runMiddleware(validateStageAdvance, req);
    assert.equal(req.validatedBody.caseId, caseId);
    assert.equal(req.idempotencyKey, "operation-key");

    await assert.rejects(runMiddleware(validateStageAdvance, request({
        body: { ...request().body, caseId: workflowId }
    })), { code: "WORKFLOW_ADVANCE_VALIDATION_ERROR" });
    await assert.rejects(runMiddleware(validateStageAdvance, request({
        get() { return undefined; }
    })), { code: "IDEMPOTENCY_KEY_REQUIRED" });
});

test("internal lifecycle eligibility requests require matching tenant, workflow, case and gated target", async () => {
    const req = request({
        body: {
            caseId,
            organizationId: "55555555-5555-4555-8555-555555555555",
            workflowId,
            targetLifecycleState: "APPROVED"
        }
    });
    await runMiddleware(validateCaseId, req);
    await runMiddleware(validateLifecycleEligibility, req);
    assert.equal(req.validatedBody.targetLifecycleState, "APPROVED");

    await assert.rejects(runMiddleware(validateLifecycleEligibility, request({
        body: {
            caseId: workflowId,
            organizationId: "55555555-5555-4555-8555-555555555555",
            workflowId,
            targetLifecycleState: "APPROVED"
        }
    })), { code: "WORKFLOW_ADVANCE_VALIDATION_ERROR" });
    await assert.rejects(runMiddleware(validateLifecycleEligibility, request({
        body: {
            caseId,
            organizationId: "55555555-5555-4555-8555-555555555555",
            workflowId,
            targetLifecycleState: "OPEN"
        }
    })), { code: "WORKFLOW_ADVANCE_VALIDATION_ERROR" });
});

test("internal workflow provisioning requires matching case and idempotency key", async () => {
    const validation = require("../src/runtime/progression.validation");
    const req = {
        params: { caseId: "11111111-1111-4111-8111-111111111111" },
        body: {
            caseId: "11111111-1111-4111-8111-111111111111",
            organizationId: "22222222-2222-4222-8222-222222222222",
            workflowId: "33333333-3333-4333-8333-333333333333",
            requestedBy: "44444444-4444-4444-8444-444444444444",
            approvalReasons: {}
        },
        get() { return "case-workflow-instance:key"; }
    };
    let error;
    validation.validateWorkflowInstanceProvision(req, {}, (value) => { error = value; });
    assert.equal(error, undefined);
    assert.equal(req.idempotencyKey, "case-workflow-instance:key");
    assert.deepEqual(req.validatedBody.approvalReasons, {});

    req.body.caseId = "55555555-5555-4555-8555-555555555555";
    validation.validateWorkflowInstanceProvision(req, {}, (value) => { error = value; });
    assert.equal(error.status, 400);
});
