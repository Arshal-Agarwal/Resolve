const { z } = require("zod");
const { HttpError } = require("../errors/HttpError");

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const priorities = ["low", "medium", "high"];
const lifecycleStates = ["OPEN", "ASSIGNED", "INVESTIGATION", "REVIEW", "APPROVED", "REJECTED", "RESOLVED", "REOPENED"];
const uiStatuses = ["open", "in_review", "blocked", "resolved"];
const roleIds = z.array(z.string().trim().min(1).max(100)).max(100)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, "Values must be unique");
const uuidIds = z.array(uuid).max(100)
    .refine((ids) => new Set(ids).size === ids.length, "Values must be unique");

const assignmentFields = {
    assignedUserId: uuid.nullable().optional(),
    assignedUserIds: uuidIds.optional(),
    assignedTeamId: uuid.nullable().optional(),
    assignedTeamIds: uuidIds.optional(),
    assignedRoleId: z.string().trim().min(1).max(100).nullable().optional(),
    assignedRoleIds: roleIds.optional()
};

const createSchema = z.object({
    title: z.string().trim().min(1).max(255),
    summary: z.string().max(10000).optional().default(""),
    priority: z.enum(priorities).optional().default("medium"),
    workflowId: uuid.nullable().optional(),
    workflowApprovalReasons: z.record(uuid, z.string().trim().max(4000)).optional().default({}),
    ownerUserId: uuid.nullable().optional(),
    ...assignmentFields
}).strict();

const updateSchema = z.object({
    title: z.string().trim().min(1).max(255).optional(),
    summary: z.string().max(10000).optional(),
    priority: z.enum(priorities).optional(),
    workflowId: uuid.nullable().optional()
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field must be provided");

const assignmentSchema = z.object({
    ownerUserId: uuid.nullable().optional(),
    ...assignmentFields
}).strict().refine((value) => Object.keys(value).length > 0, "At least one assignment field must be provided");
const transitionSchema = z.object({
    targetLifecycleState: z.enum(lifecycleStates),
    reason: z.string().trim().min(1).max(2000).optional()
}).strict();
const blockSchema = z.object({
    reason: z.string().trim().min(1).max(2000)
}).strict();
const commentSchema = z.object({
    body: z.string().trim().min(1).max(10000),
    parentId: uuid.nullable().optional().default(null)
}).strict();
const workflowStageAdvanceSchema = z.object({
    convictionNote: z.string().trim().min(1).max(4000)
}).strict();
const listQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(200).optional(),
    status: z.enum(uiStatuses).optional(),
    lifecycleState: z.enum(lifecycleStates).optional(),
    priority: z.enum(priorities).optional(),
    workflowId: uuid.optional(),
    ownerUserId: uuid.optional(),
    assignedUserId: uuid.optional(),
    assignedTeamId: uuid.optional(),
    createdBy: uuid.optional(),
    sort: z.enum(["createdAt", "updatedAt", "ref", "title", "priority"]).default("createdAt"),
    sortDirection: z.enum(["asc", "desc"]).default("desc")
}).strict();
const commentsQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20)
}).strict();
const historyQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20)
}).strict();

function fieldErrors(error) {
    return error.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        code: issue.code === "unrecognized_keys" ? "UNKNOWN_FIELD" : "INVALID_VALUE",
        message: issue.message
    }));
}

function normalizeAssignments(body) {
    const result = { ...body };
    const pairs = [
        ["assignedUserId", "assignedUserIds"],
        ["assignedTeamId", "assignedTeamIds"],
        ["assignedRoleId", "assignedRoleIds"]
    ];
    for (const [singularKey, pluralKey] of pairs) {
        const singularPresent = Object.hasOwn(result, singularKey);
        const pluralPresent = Object.hasOwn(result, pluralKey);
        if (singularPresent && pluralPresent) {
            const singular = result[singularKey];
            const expected = singular ? [singular] : [];
            const canonicalize = (values) => values.map((value) =>
                typeof value === "string" ? value.toLowerCase() : value
            );
            if (JSON.stringify(canonicalize(expected)) !== JSON.stringify(canonicalize(result[pluralKey]))) {
                throw new HttpError(400, "CASE_VALIDATION_ERROR", "Request validation failed", [
                    { field: pluralKey, code: "CONFLICTING_VALUES", message: `${singularKey} and ${pluralKey} must identify the same assignment` }
                ]);
            }
        } else if (singularPresent) {
            result[pluralKey] = result[singularKey] ? [result[singularKey]] : [];
        }
        delete result[singularKey];
    }
    return result;
}

function parseBody(schema, req, next) {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
        return next(new HttpError(400, "CASE_VALIDATION_ERROR", "Request validation failed", fieldErrors(parsed.error)));
    }
    try {
        req.validatedBody = normalizeAssignments(parsed.data);
        if (req.validatedBody.priority) {
            req.validatedBody.priority = req.validatedBody.priority.toUpperCase();
        }
        return next();
    } catch (error) {
        return next(error);
    }
}

function validateCreateCase(req, res, next) {
    return parseBody(createSchema, req, next);
}

function validateUpdateCase(req, res, next) {
    return parseBody(updateSchema, req, next);
}

function validateAssignment(req, res, next) {
    return parseBody(assignmentSchema, req, next);
}

function validateTransition(req, res, next) {
    return parseBody(transitionSchema, req, next);
}

function validateBlock(req, res, next) {
    return parseBody(blockSchema, req, next);
}

function validateComment(req, res, next) {
    return parseBody(commentSchema, req, next);
}

function validateWorkflowStageAdvance(req, res, next) {
    return parseBody(workflowStageAdvanceSchema, req, next);
}

function validateListQuery(req, res, next) {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
        return next(new HttpError(400, "CASE_VALIDATION_ERROR", "Request validation failed", fieldErrors(parsed.error)));
    }
    req.validatedQuery = parsed.data;
    return next();
}

function validateHistoryQuery(req, res, next) {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
        return next(new HttpError(400, "CASE_VALIDATION_ERROR", "Request validation failed", fieldErrors(parsed.error)));
    }
    req.validatedHistoryQuery = parsed.data;
    return next();
}

function validateCommentsQuery(req, res, next) {
    const parsed = commentsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
        return next(new HttpError(400, "CASE_VALIDATION_ERROR", "Request validation failed", fieldErrors(parsed.error)));
    }
    req.validatedCommentsQuery = parsed.data;
    return next();
}

function validateCaseIdParam(req, res, next) {
    if (!uuid.safeParse(req.params.caseId).success) {
        return next(new HttpError(404, "CASE_NOT_FOUND", "Case not found"));
    }
    return next();
}

function getExpectedVersion(req) {
    const header = req.get("if-match");
    const match = header && header.match(/^"?([1-9]\d*)"?$/);
    if (!match) {
        throw new HttpError(
            header ? 400 : 428,
            header ? "CASE_INVALID_VERSION" : "CASE_VERSION_REQUIRED",
            header ? "If-Match must contain the case version" : "If-Match is required"
        );
    }
    const version = Number(match[1]);
    if (!Number.isSafeInteger(version)) {
        throw new HttpError(400, "CASE_INVALID_VERSION", "If-Match must contain a safe integer version");
    }
    return version;
}

module.exports = {
    validateCreateCase,
    validateUpdateCase,
    validateAssignment,
    validateTransition,
    validateBlock,
    validateComment,
    validateWorkflowStageAdvance,
    validateListQuery,
    validateHistoryQuery,
    validateCommentsQuery,
    validateCaseIdParam,
    getExpectedVersion
};
