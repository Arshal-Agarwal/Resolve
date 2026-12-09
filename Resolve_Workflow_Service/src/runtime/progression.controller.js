const runtimeRepository = require("./runtime.repository");

function createProgressionController({ repository = runtimeRepository } = {}) {
    return {
        async advanceStage(req, res) {
            const body = req.validatedBody;
            const result = await repository.advanceWorkflowStage({
                tenantId: body.organizationId,
                caseId: body.caseId,
                workflowId: body.workflowId,
                operationId: body.operationId,
                requestedBy: body.requestedBy,
                expectedCaseVersion: body.expectedCaseVersion,
                convictionNote: body.convictionNote,
                idempotencyKey: req.idempotencyKey
            });
            return res.status(200).json(result);
        },
        async checkLifecycleEligibility(req, res) {
            const body = req.validatedBody;
            const result = await repository.checkCaseLifecycleEligibility({
                tenantId: body.organizationId,
                caseId: body.caseId,
                workflowId: body.workflowId,
                targetLifecycleState: body.targetLifecycleState
            });
            return res.status(200).json(result);
        }
    };
}

module.exports = createProgressionController();
module.exports.createProgressionController = createProgressionController;
