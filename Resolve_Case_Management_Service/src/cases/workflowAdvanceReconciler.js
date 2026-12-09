const repository = require("./cases.repository");
const { advanceWorkflowStage } = require("../security/workflowClient");

async function runWorkflowAdvanceReconciliation({
    casesRepository = repository,
    workflowClient = { advanceWorkflowStage },
    logger = console
} = {}) {
    const commands = await casesRepository.claimPendingWorkflowAdvances();
    for (const command of commands) {
        const requestBody = command.request_body;
        try {
            const workflowResult = await workflowClient.advanceWorkflowStage({
                operationId: command.operation_id,
                workflowId: command.workflow_id,
                caseId: command.case_id,
                organizationId: command.tenant_id,
                actorId: command.actor_id,
                expectedVersion: command.expected_version,
                convictionNote: requestBody.convictionNote,
                idempotencyKey: command.idempotency_key
            });
            await casesRepository.completeWorkflowAdvance({
                tenantId: command.tenant_id,
                caseId: command.case_id,
                idempotencyKey: command.idempotency_key,
                operationId: command.operation_id,
                workflowResult,
                requestId: command.request_id,
                traceId: command.trace_id
            });
        } catch (error) {
            if (error.code === "WORKFLOW_STAGE_ADVANCE_REJECTED") {
                await casesRepository.failWorkflowAdvance({
                    tenantId: command.tenant_id,
                    caseId: command.case_id,
                    idempotencyKey: command.idempotency_key,
                    operationId: command.operation_id,
                    failure: {
                        status: error.status || 409,
                        code: error.code,
                        message: error.message
                    }
                });
                continue;
            }
            await casesRepository.retryWorkflowAdvance({
                operationId: command.operation_id,
                error
            });
            logger.warn("Workflow stage advancement will be retried", {
                operationId: command.operation_id,
                code: error.code || "WORKFLOW_RECONCILIATION_ERROR"
            });
        }
    }
}

function startWorkflowAdvanceReconciler(logger = console) {
    const env = require("../config/env");
    let active = false;
    let stopped = false;
    const tick = async () => {
        if (active || stopped) return;
        active = true;
        try {
            await runWorkflowAdvanceReconciliation({ logger });
        } catch (error) {
            logger.error("Workflow stage advancement reconciliation failed", {
                code: error.code || "WORKFLOW_RECONCILIATION_ERROR",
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

module.exports = {
    runWorkflowAdvanceReconciliation,
    startWorkflowAdvanceReconciler
};
