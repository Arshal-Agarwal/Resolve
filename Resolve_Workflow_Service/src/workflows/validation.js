const { z } = require("zod");
const { HttpError } = require("../errors/HttpError");

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const configObject = z.record(z.string(), z.unknown());
const taskConfigSchema = z.object({
    description: z.string().max(10000).optional().default(""),
    required: z.boolean().optional().default(false),
    priority: z.enum(["low", "medium", "high"]).optional().default("medium"),
    assigneeRule: z.discriminatedUnion("type", [
        z.object({ type: z.literal("user"), id: uuid }).strict(),
        z.object({ type: z.literal("team"), id: uuid }).strict(),
        z.object({ type: z.literal("role"), id: z.string().trim().min(1).max(100) }).strict()
    ]).optional(),
    dueDateRule: z.object({
        durationDays: z.number().int().min(1).max(3650)
    }).strict().optional()
}).strict();
const approvalConfigSchema = z.object({
    approver: z.discriminatedUnion("type", [
        z.object({ type: z.literal("user"), id: uuid }).strict(),
        z.object({
            type: z.literal("role"),
            id: z.string().trim().min(1).max(100)
        }).strict()
    ]).optional(),
    reasonRequired: z.boolean().optional().default(true),
    expiresInHours: z.number().int().min(1).max(8760).optional()
}).strict();

const createWorkflowSchema = z.object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(10000).optional().default("")
}).strict();
const updateWorkflowSchema = z.object({
    name: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(10000).optional()
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field must be provided");
const createStageSchema = z.object({
    name: z.string().trim().min(1).max(255),
    description: z.string().max(10000).optional().default("")
}).strict();
const updateStageSchema = z.object({
    name: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(10000).optional()
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field must be provided");
const createNodeSchema = z.object({
    kind: z.enum(["task", "approval"]),
    title: z.string().trim().min(1).max(255),
    parentId: uuid.nullable().optional().default(null),
    config: configObject.optional()
}).strict();
const updateNodeSchema = z.object({
    title: z.string().trim().min(1).max(255).optional(),
    parentId: uuid.nullable().optional(),
    config: configObject.optional()
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field must be provided");
const orderSchema = z.object({
    ids: z.array(uuid).min(1).max(500)
        .refine((ids) => new Set(ids).size === ids.length, "IDs must be unique")
}).strict();
const listQuerySchema = z.object({
    page: z.coerce.number().int().min(0).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["draft", "active", "archived"]).optional(),
    q: z.string().trim().min(2).max(120).optional()
}).strict();

function validationErrors(error) {
    return error.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        code: issue.code === "unrecognized_keys" ? "UNKNOWN_FIELD" : "INVALID_VALUE",
        message: issue.message
    }));
}

function parseBody(schema, req, next) {
    const result = schema.safeParse(req.body);
    if (!result.success) {
        return next(new HttpError(400, "WORKFLOW_VALIDATION_ERROR", "Request validation failed", validationErrors(result.error)));
    }
    req.validatedBody = result.data;
    return next();
}

function parseQuery(schema, req, next) {
    const result = schema.safeParse(req.query);
    if (!result.success) {
        return next(new HttpError(400, "WORKFLOW_VALIDATION_ERROR", "Request validation failed", validationErrors(result.error)));
    }
    req.validatedQuery = result.data;
    return next();
}

function validateNodeConfig(kind, config = {}) {
    const schema = kind === "task" ? taskConfigSchema : approvalConfigSchema;
    const parsed = schema.safeParse(config);
    if (!parsed.success) {
        throw new HttpError(400, "WORKFLOW_VALIDATION_ERROR", "Node configuration is invalid", validationErrors(parsed.error));
    }
    return parsed.data;
}

function validateNodeTree(nodes) {
    const nodeById = new Map(nodes.map((node) => [node.id.toLowerCase(), node]));
    if (nodeById.size !== nodes.length) {
        throw new HttpError(400, "WORKFLOW_VALIDATION_ERROR", "Node IDs must be unique");
    }
    for (const node of nodes) {
        if (!node.parentId) {
            continue;
        }
        const parent = nodeById.get(node.parentId.toLowerCase());
        if (!parent || parent.stageId !== node.stageId) {
            throw new HttpError(400, "WORKFLOW_INVALID_PARENT", "A parent node must exist in the same stage");
        }
    }

    const colors = new Map();
    for (const node of nodes) {
        const path = [];
        let current = node;
        while (current && colors.get(current.id.toLowerCase()) !== 2) {
            const currentId = current.id.toLowerCase();
            if (colors.get(currentId) === 1) {
                throw new HttpError(400, "WORKFLOW_NODE_CYCLE", "Node parent relationships cannot contain cycles");
            }
            colors.set(currentId, 1);
            path.push(current);
            current = current.parentId ? nodeById.get(current.parentId.toLowerCase()) : undefined;
        }
        for (const pathNode of path) {
            colors.set(pathNode.id.toLowerCase(), 2);
        }
    }
}

function validateIdParam(req, res, next) {
    if (!uuid.safeParse(req.params.workflowId).success) {
        return next(new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found"));
    }
    return next();
}

function middleware(schema) {
    return (req, res, next) => parseBody(schema, req, next);
}

module.exports = {
    uuid,
    configObject,
    validateNodeConfig,
    validateNodeTree,
    validateIdParam,
    validateCreateWorkflow: middleware(createWorkflowSchema),
    validateUpdateWorkflow: middleware(updateWorkflowSchema),
    validateCreateStage: middleware(createStageSchema),
    validateUpdateStage: middleware(updateStageSchema),
    validateCreateNode: middleware(createNodeSchema),
    validateUpdateNode: middleware(updateNodeSchema),
    validateStageOrder: middleware(orderSchema),
    validateNodeOrder: middleware(orderSchema),
    validateListQuery: (req, res, next) => parseQuery(listQuerySchema, req, next)
};
