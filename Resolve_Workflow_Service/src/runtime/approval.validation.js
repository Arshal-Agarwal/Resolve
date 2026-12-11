const { z } = require("zod");
const { HttpError } = require("../errors/HttpError");

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const approverSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("user"), id: uuid }).strict(),
    z.object({ type: z.literal("role"), id: z.string().trim().min(1).max(100) }).strict()
]);

const createApprovalSchema = z.object({
    workflowInstanceId: uuid,
    stageId: uuid,
    title: z.string().trim().min(1).max(255).optional().default("Case approval request"),
    approver: approverSchema,
    reason: z.string().trim().min(1).max(4000),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional().default(null)
}).strict();
const listApprovalsSchema = z.object({
    page: z.coerce.number().int().min(0).max(1000000).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["pending", "approved", "rejected", "expired", "changes_requested"]).optional()
}).strict();
const decisionSchema = z.object({
    decisionNote: z.string().trim().max(4000).optional().default("")
}).strict();
const requestChangesSchema = z.object({
    decisionNote: z.string().trim().min(1).max(4000)
}).strict();
const approvalSubmissionSchema = z.object({
    requestText: z.string().trim().min(1).max(4000)
}).strict();

function validationError(error) {
    return new HttpError(400, "APPROVAL_VALIDATION_ERROR", "Request validation failed",
        error.issues.map((issue) => ({
            field: issue.path.join(".") || "body",
            code: issue.code === "unrecognized_keys" ? "UNKNOWN_FIELD" : "INVALID_VALUE",
            message: issue.message
        })));
}

function body(schema) {
    return (req, res, next) => {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return next(validationError(parsed.error));
        }
        req.validatedBody = parsed.data;
        return next();
    };
}

function listQuery(req, res, next) {
    const parsed = listApprovalsSchema.safeParse(req.query);
    if (!parsed.success) {
        return next(validationError(parsed.error));
    }
    req.validatedQuery = parsed.data;
    return next();
}

function validateApprovalId(req, res, next) {
    const parsed = uuid.safeParse(req.params.approvalId);
    if (!parsed.success) {
        return next(new HttpError(404, "APPROVAL_NOT_FOUND", "Approval not found"));
    }
    req.params.approvalId = parsed.data;
    return next();
}

function validateIdempotencyKey(req, res, next) {
    const key = req.get("idempotency-key");
    if (!key || !key.trim() || key.length > 255) {
        return next(new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key must contain 1 to 255 characters"));
    }
    req.idempotencyKey = key;
    return next();
}

module.exports = {
    validateCreateApproval: body(createApprovalSchema),
    validateDecision: body(decisionSchema),
    validateRequestChanges: body(requestChangesSchema),
    validateApprovalSubmission: body(approvalSubmissionSchema),
    validateListApprovals: listQuery,
    validateApprovalId,
    validateIdempotencyKey
};
