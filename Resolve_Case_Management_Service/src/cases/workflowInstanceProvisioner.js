const repository = require("./cases.repository");
const { createWorkflowInstance } = require("../security/workflowClient");

async function runWorkflowInstanceProvisioning({
    casesRepository = repository,
    workflowClient = { createWorkflowInstance },
    logger = console
} = {}) {
    const commands = await casesRepository.claimPendingWorkflowInstanceProvisioning();
    for (const command of commands) {
        try {
            const instance = await workflowClient.createWorkflowInstance({
                tenantId: command.tenant_id,
                caseId: command.case_id,
                workflowId: command.workflow_id,
                actorId: command.requested_by,
                approvalReasons: command.approval_reasons,
                idempotencyKey: command.idempotency_key,
                requestId: command.request_id,
                traceId: command.trace_id
            });
            await casesRepository.completeWorkflowInstanceProvisioning({
                tenantId: command.tenant_id,
                caseId: command.case_id,
                instance
            });
        } catch (error) {
            const status = error.statusCode || error.status;
            const permanent = status >= 400 && status < 500;
            const input = {
                tenantId: command.tenant_id,
                caseId: command.case_id,
                error
            };
            if (permanent) {
                await casesRepository.failWorkflowInstanceProvisioning(input);
            } else {
                await casesRepository.retryWorkflowInstanceProvisioning(input);
            }
            logger.warn("Workflow instance provisioning did not complete", {
                caseId: command.case_id,
                tenantId: command.tenant_id,
                permanent,
                code: error.code || "WORKFLOW_PROVISIONING_ERROR"
            });
        }
    }
}

function startWorkflowInstanceProvisioner(logger = console) {
    const env = require("../config/env");
    let active = false;
    let stopped = false;
    const tick = async () => {
        if (active || stopped) return;
        active = true;
        try {
            await runWorkflowInstanceProvisioning({ logger });
        } catch (error) {
            logger.error("Workflow instance provisioning poll failed", {
                code: error.code || "WORKFLOW_PROVISIONING_ERROR",
                message: error.message
            });
        } finally {
            active = false;
        }
    };
    void tick();
    const timer = setInterval(() => void tick(), env.outboxPollIntervalMs);
    timer.unref();
    return async () => {
        stopped = true;
        clearInterval(timer);
        while (active) await new Promise((resolve) => setTimeout(resolve, 10));
    };
}

module.exports = { runWorkflowInstanceProvisioning, startWorkflowInstanceProvisioner };
