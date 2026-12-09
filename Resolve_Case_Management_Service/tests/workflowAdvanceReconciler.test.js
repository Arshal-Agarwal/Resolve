process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://case:case@localhost:5432/case";
process.env.JWT_JWKS_URL = process.env.JWT_JWKS_URL || "http://localhost:4001/.well-known/jwks.json";
process.env.JWT_ISSUER = process.env.JWT_ISSUER || "resolve-authentication-service";
process.env.REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || "test-internal-service-token-at-least-32";
process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || "test-internal-jwt-secret-at-least-32-characters";
process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || "http://localhost:4300";
process.env.USER_TEAM_SERVICE_URL = process.env.USER_TEAM_SERVICE_URL || "http://localhost:8080";

const test = require("node:test");
const assert = require("node:assert/strict");
const { runWorkflowAdvanceReconciliation } = require("../src/cases/workflowAdvanceReconciler");

function command() {
    return {
        tenant_id: "tenant-id",
        case_id: "case-id",
        idempotency_key: "advance-key",
        operation_id: "operation-id",
        actor_id: "actor-id",
        expected_version: 3,
        workflow_id: "workflow-id",
        request_body: { convictionNote: "Reviewed the evidence" },
        request_id: "request-id",
        trace_id: "trace-id"
    };
}

test("pending stage-advance commands are replayed and completed with the same operation identity", async () => {
    let workflowRequest;
    let completion;
    await runWorkflowAdvanceReconciliation({
        casesRepository: {
            async claimPendingWorkflowAdvances() { return [command()]; },
            async completeWorkflowAdvance(input) { completion = input; }
        },
        workflowClient: {
            async advanceWorkflowStage(input) {
                workflowRequest = input;
                return { workflowInstanceId: "instance-id", stageId: "stage-id", stageName: "Review", advancedAt: "2026-01-01T00:00:00.000Z" };
            }
        },
        logger: { warn() {}, error() {} }
    });

    assert.equal(workflowRequest.operationId, "operation-id");
    assert.equal(workflowRequest.idempotencyKey, "advance-key");
    assert.equal(workflowRequest.convictionNote, "Reviewed the evidence");
    assert.equal(completion.workflowResult.stageId, "stage-id");
    assert.equal(completion.requestId, "request-id");
});

test("transient Workflow failures release the command for a backoff retry", async () => {
    let retry;
    await runWorkflowAdvanceReconciliation({
        casesRepository: {
            async claimPendingWorkflowAdvances() { return [command()]; },
            async retryWorkflowAdvance(input) { retry = input; }
        },
        workflowClient: {
            async advanceWorkflowStage() {
                throw Object.assign(new Error("temporarily unavailable"), { code: "WORKFLOW_UNAVAILABLE" });
            }
        },
        logger: { warn() {}, error() {} }
    });
    assert.equal(retry.operationId, "operation-id");
});

test("definitive Workflow rejections fail the command instead of retrying it forever", async () => {
    let failure;
    let retried = false;
    await runWorkflowAdvanceReconciliation({
        casesRepository: {
            async claimPendingWorkflowAdvances() { return [command()]; },
            async failWorkflowAdvance(input) { failure = input; },
            async retryWorkflowAdvance() { retried = true; }
        },
        workflowClient: {
            async advanceWorkflowStage() {
                throw Object.assign(new Error("Required task incomplete"), {
                    status: 409,
                    code: "WORKFLOW_STAGE_ADVANCE_REJECTED"
                });
            }
        },
        logger: { warn() {}, error() {} }
    });
    assert.equal(failure.operationId, "operation-id");
    assert.equal(retried, false);
});
