const runtimeRepository = require("./runtime.repository");
const workflowsRepository = require("../workflows/workflows.repository");
const { assignmentTargetsFromDefinition } = require("./runtime.controller");
const { resolveAssignmentTargets } = require("../security/assignmentTargetClient");
const { resolveRoleReferences } = require("../security/roleClient");
const { HttpError } = require("../errors/HttpError");

function createProgressionController({
    repository = runtimeRepository,
    definitionRepository = workflowsRepository,
    validateAssignmentTargets = resolveAssignmentTargets,
    resolveRoles = resolveRoleReferences,
    getAssignmentTargets = assignmentTargetsFromDefinition
} = {}) {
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
        },
        async provisionWorkflowInstance(req, res) {
            const body = req.validatedBody;
            const workflow = await definitionRepository.getWorkflow(body.organizationId, body.workflowId);
            if (workflow.status !== "active") {
                throw new HttpError(409, "WORKFLOW_NOT_ACTIVE", "Only active workflows can be started");
            }
            const definition = await definitionRepository.getVersion(
                body.organizationId,
                workflow.id,
                workflow.version
            );
            const reasonEntries = Object.entries(body.approvalReasons)
                .map(([nodeId, reason]) => [nodeId.toLowerCase(), reason]);
            const reasons = new Map(reasonEntries);
            const approvalNodeIds = new Set();
            for (const stage of definition.stages) {
                for (const node of stage.nodes) {
                    if (node.kind !== "approval") continue;
                    approvalNodeIds.add(node.id.toLowerCase());
                    if ((node.config || {}).reasonRequired !== false && !reasons.has(node.id.toLowerCase())) {
                        throw new HttpError(400, "APPROVAL_REASON_REQUIRED", "A reason is required for every approval request");
                    }
                }
            }
            if (reasonEntries.some(([nodeId]) => !approvalNodeIds.has(nodeId))) {
                throw new HttpError(400, "APPROVAL_REASON_INVALID", "Approval reasons must reference an approval node in the workflow version");
            }
            const targets = getAssignmentTargets(definition);
            await validateAssignmentTargets(body.organizationId, {
                userIds: targets.userIds,
                teamIds: targets.teamIds
            });
            const approvalRoleIds = Object.fromEntries(
                await resolveRoles(body.organizationId, targets.roleReferences)
            );
            const instance = await repository.createWorkflowInstance({
                tenantId: body.organizationId,
                caseId: body.caseId,
                workflowId: workflow.id,
                workflowVersion: workflow.version,
                actorId: body.requestedBy,
                approvalReasons: Object.fromEntries(reasons),
                approvalRoleIds,
                idempotencyKey: req.idempotencyKey,
                requestId: body.requestId,
                traceId: body.traceId
            });
            return res.status(201).json(instance);
        }
    };
}

module.exports = createProgressionController();
module.exports.createProgressionController = createProgressionController;
