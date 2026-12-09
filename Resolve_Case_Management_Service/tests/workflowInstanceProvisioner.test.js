const test = require("node:test");
const assert = require("node:assert/strict");
const { runWorkflowInstanceProvisioning } = require("../src/cases/workflowInstanceProvisioner");

const command = {
    tenant_id: "tenant-1",
    case_id: "case-1",
    workflow_id: "workflow-1",
    requested_by: "user-1",
    approval_reasons: {},
    idempotency_key: "case-workflow-instance:tenant-1:case-1",
    request_id: "request-1",
    trace_id: "trace-1"
};

function dependencies(error) {
    const calls = [];
    return {
        calls,
        casesRepository: {
            async claimPendingWorkflowInstanceProvisioning() { return [command]; },
            async completeWorkflowInstanceProvisioning(input) { calls.push(["complete", input]); },
            async retryWorkflowInstanceProvisioning(input) { calls.push(["retry", input]); },
            async failWorkflowInstanceProvisioning(input) { calls.push(["fail", input]); }
        },
        workflowClient: {
            async createWorkflowInstance(input) {
                calls.push(["create", input]);
                if (error) throw error;
                return { workflowInstanceId: "instance-1" };
            }
        },
        logger: { warn() {}, error() {} }
    };
}

test("provisions a workflow instance using the durable tenant-scoped idempotency key", async () => {
    const deps = dependencies();
    await runWorkflowInstanceProvisioning(deps);
    assert.deepEqual(deps.calls[0], ["create", {
        tenantId: command.tenant_id,
        caseId: command.case_id,
        workflowId: command.workflow_id,
        actorId: command.requested_by,
        approvalReasons: command.approval_reasons,
        idempotencyKey: command.idempotency_key,
        requestId: command.request_id,
        traceId: command.trace_id
    }]);
    assert.equal(deps.calls[1][0], "complete");
});

test("retries transient Workflow failures", async () => {
    const deps = dependencies(Object.assign(new Error("offline"), { statusCode: 503 }));
    await runWorkflowInstanceProvisioning(deps);
    assert.equal(deps.calls[1][0], "retry");
});

test("marks definitive Workflow validation failures for operator-visible repair", async () => {
    const deps = dependencies(Object.assign(new Error("workflow inactive"), { status: 409 }));
    await runWorkflowInstanceProvisioning(deps);
    assert.equal(deps.calls[1][0], "fail");
});
