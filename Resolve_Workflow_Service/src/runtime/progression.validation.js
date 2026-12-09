const { z } = require("zod");
const { HttpError } = require("../errors/HttpError");

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const stageAdvanceSchema = z.object({
    operationId: uuid,
    workflowId: uuid,
    caseId: uuid,
    organizationId: uuid,
    requestedBy: uuid,
    expectedCaseVersion: z.number().int().positive(),
    convictionNote: z.string().trim().min(1).max(4000)
}).strict();
const lifecycleEligibilitySchema = z.object({
    caseId: uuid,
    organizationId: uuid,
    workflowId: uuid,
    targetLifecycleState: z.enum(["REVIEW", "APPROVED", "REJECTED", "RESOLVED"])
}).strict();
const workflowInstanceProvisionSchema = z.object({
    organizationId: uuid,
    caseId: uuid,
    workflowId: uuid,
    requestedBy: uuid,
    approvalReasons: z.record(uuid, z.string().trim().max(4000)).default({}),
    requestId: z.string().max(128).optional(),
    traceId: z.string().max(128).optional()
}).strict();

function validationError(error) {
    return new HttpError(400, "WORKFLOW_ADVANCE_VALIDATION_ERROR", "Request validation failed",
        error.issues.map((issue) => ({
            field: issue.path.join(".") || "body",
            code: issue.code === "unrecognized_keys" ? "UNKNOWN_FIELD" : "INVALID_VALUE",
            message: issue.message
        })));
}

function validateCaseId(req, res, next) {
    const parsed = uuid.safeParse(req.params.caseId);
    if (!parsed.success) {
        return next(new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found"));
    }
    req.params.caseId = parsed.data;
    return next();
}

function validateStageAdvance(req, res, next) {
    const parsed = stageAdvanceSchema.safeParse(req.body);
    if (!parsed.success) {
        return next(validationError(parsed.error));
    }
    if (parsed.data.caseId !== req.params.caseId) {
        return next(new HttpError(400, "WORKFLOW_ADVANCE_VALIDATION_ERROR", "Case ID must match the route"));
    }
    const key = req.get("idempotency-key");
    if (!key || !key.trim() || key.length > 255) {
        return next(new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key must contain 1 to 255 characters"));
    }
    req.validatedBody = parsed.data;
    req.idempotencyKey = key;
    return next();
}

function validateLifecycleEligibility(req, res, next) {
    const parsed = lifecycleEligibilitySchema.safeParse(req.body);
    if (!parsed.success) {
        return next(validationError(parsed.error));
    }
    if (parsed.data.caseId !== req.params.caseId) {
        return next(new HttpError(400, "WORKFLOW_ADVANCE_VALIDATION_ERROR", "Case ID must match the route"));
    }
    req.validatedBody = parsed.data;
    return next();
}

function validateWorkflowInstanceProvision(req, res, next) {
    const parsed = workflowInstanceProvisionSchema.safeParse(req.body);
    if (!parsed.success) return next(validationError(parsed.error));
    if (parsed.data.caseId !== req.params.caseId) {
        return next(new HttpError(400, "WORKFLOW_ADVANCE_VALIDATION_ERROR", "Case ID must match the route"));
    }
    const key = req.get("idempotency-key");
    if (!key || !key.trim() || key.length > 255) {
        return next(new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key must contain 1 to 255 characters"));
    }
    req.validatedBody = parsed.data;
    req.idempotencyKey = key;
    return next();
}

module.exports = {
    validateCaseId,
    validateStageAdvance,
    validateLifecycleEligibility,
    validateWorkflowInstanceProvision
};
