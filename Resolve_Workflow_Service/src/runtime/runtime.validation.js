const { z } = require("zod");
const { HttpError } = require("../errors/HttpError");

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const dependencies = z.array(uuid).max(100)
    .refine((ids) => new Set(ids).size === ids.length, "Dependency IDs must be unique");
const assignmentFields = {
    assigneeUserId: uuid.nullable().optional(),
    assigneeTeamId: uuid.nullable().optional()
};

const createTaskSchema = z.object({
    caseId: uuid,
    title: z.string().trim().min(1).max(255),
    description: z.string().max(10000).optional().default(""),
    priority: z.enum(["low", "medium", "high"]).optional().default("medium"),
    assigneeUserId: uuid.nullable().optional().default(null),
    assigneeTeamId: uuid.nullable().optional().default(null),
    dueDate: z.string().datetime({ offset: true }).nullable().optional().default(null),
    requiredForStage: z.boolean().optional().default(false),
    workflowInstanceId: uuid.optional(),
    stageId: uuid.optional(),
    dependsOnTaskIds: dependencies.optional().default([])
}).strict().superRefine((value, context) => {
    if (value.assigneeUserId && value.assigneeTeamId) {
        context.addIssue({
            code: "custom",
            path: ["assigneeTeamId"],
            message: "A task can be assigned to either a user or a team, not both"
        });
    }
    if (Boolean(value.workflowInstanceId) !== Boolean(value.stageId)) {
        context.addIssue({
            code: "custom",
            path: ["stageId"],
            message: "workflowInstanceId and stageId must be supplied together"
        });
    }
    if (value.requiredForStage && !value.stageId) {
        context.addIssue({
            code: "custom",
            path: ["requiredForStage"],
            message: "A required-for-stage task must belong to a workflow stage"
        });
    }
});

const updateTaskSchema = z.object({
    title: z.string().trim().min(1).max(255).optional(),
    description: z.string().max(10000).optional(),
    status: z.enum(["pending", "in_progress"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    ...assignmentFields,
    dueDate: z.string().datetime({ offset: true }).nullable().optional(),
    requiredForStage: z.boolean().optional(),
    dependsOnTaskIds: dependencies.optional()
}).strict().superRefine((value, context) => {
    if (value.assigneeUserId && value.assigneeTeamId) {
        context.addIssue({
            code: "custom",
            path: ["assigneeTeamId"],
            message: "A task can be assigned to either a user or a team, not both"
        });
    }
    if (Object.keys(value).length === 0) {
        context.addIssue({
            code: "custom",
            message: "At least one field must be provided"
        });
    }
});

const createInstanceSchema = z.object({
    workflowId: uuid,
    approvalReasons: z.record(
        z.string().uuid(),
        z.string().trim().min(1).max(4000)
    ).optional().default({})
}).strict();
const taskListFields = {
    page: z.coerce.number().int().min(0).max(1000000).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["pending", "in_progress", "completed", "cancelled"]).optional()
};
const listTaskQuerySchema = z.object({ caseId: uuid, ...taskListFields }).strict();
const listCaseTaskQuerySchema = z.object(taskListFields).strict();
const listAssignedTaskQuerySchema = z.object(taskListFields).strict();
const listTaskSearchQuerySchema = z.object({
    q: z.string().trim().min(2).max(120),
    page: z.coerce.number().int().min(0).max(1000000).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(["pending", "in_progress", "completed", "cancelled"]).optional()
}).strict();

function validationErrors(error) {
    return error.issues.map((issue) => ({
        field: issue.path.join(".") || "body",
        code: issue.code === "unrecognized_keys" ? "UNKNOWN_FIELD" : "INVALID_VALUE",
        message: issue.message
    }));
}

function parseWith(schema, source) {
    return schema.safeParse(source);
}

function validationError(error) {
    return new HttpError(400, "TASK_VALIDATION_ERROR", "Request validation failed", validationErrors(error));
}

function body(schema) {
    return (req, res, next) => {
        const result = parseWith(schema, req.body);
        if (!result.success) {
            return next(validationError(result.error));
        }
        req.validatedBody = result.data;
        return next();
    };
}

function validateCreateTask(req, res, next) {
    let input = req.body;
    const pathCaseId = req.params && req.params.caseId;
    if (pathCaseId && input && typeof input === "object" && input.caseId === undefined) {
        input = { ...input, caseId: pathCaseId };
    }
    const result = parseWith(createTaskSchema, input);
    if (!result.success) {
        return next(validationError(result.error));
    }
    req.validatedBody = result.data;
    return next();
}

function validateListQueryWith(schema) {
    return (req, res, next) => {
        const result = parseWith(schema, req.query);
        if (!result.success) {
            return next(validationError(result.error));
        }
        req.validatedQuery = result.data;
        return next();
    };
}

function validateListQuery(req, res, next) {
    const result = parseWith(listTaskQuerySchema, req.query);
    if (!result.success) {
        return next(validationError(result.error));
    }
    req.validatedQuery = result.data;
    return next();
}

function validateTaskSearchQuery(req, res, next) {
    const result = parseWith(listTaskSearchQuerySchema, req.query);
    if (!result.success) return next(validationError(result.error));
    req.validatedQuery = result.data;
    return next();
}

function wouldCreateDependencyCycle(taskId, proposedDependencyIds, edges) {
    const dependenciesByTask = new Map();
    for (const edge of edges) {
        if (edge.task_id === taskId) {
            continue;
        }
        if (!dependenciesByTask.has(edge.task_id)) {
            dependenciesByTask.set(edge.task_id, []);
        }
        dependenciesByTask.get(edge.task_id).push(edge.depends_on_task_id);
    }
    for (const dependencyId of proposedDependencyIds) {
        const pending = [dependencyId];
        const visited = new Set();
        while (pending.length) {
            const currentId = pending.pop();
            if (currentId === taskId) {
                return true;
            }
            if (visited.has(currentId)) {
                continue;
            }
            visited.add(currentId);
            pending.push(...(dependenciesByTask.get(currentId) || []));
        }
    }
    return false;
}

function validateUuidParam(param, resource, code) {
    return (req, res, next) => {
        const parsed = uuid.safeParse(req.params[param]);
        if (!parsed.success) {
            return next(new HttpError(404, code, `${resource} not found`));
        }
        req.params[param] = parsed.data;
        return next();
    };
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
    uuid,
    validationErrors,
    wouldCreateDependencyCycle,
    validateCreateTask,
    validateUpdateTask: body(updateTaskSchema),
    validateCreateInstance: body(createInstanceSchema),
    validateIdempotencyKey,
    validateListQuery,
    validateTaskSearchQuery,
    validateAssignedTaskQuery: validateListQueryWith(listAssignedTaskQuerySchema),
    validateCaseListQuery: validateListQueryWith(listCaseTaskQuerySchema),
    validateTaskId: validateUuidParam("taskId", "Task", "TASK_NOT_FOUND"),
    validateCaseId: validateUuidParam("caseId", "Case", "CASE_NOT_FOUND"),
    validateInstanceId: validateUuidParam("instanceId", "Workflow instance", "WORKFLOW_INSTANCE_NOT_FOUND")
};
