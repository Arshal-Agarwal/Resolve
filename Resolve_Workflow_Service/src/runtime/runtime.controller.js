const runtimeRepository = require("./runtime.repository");
const workflowsRepository = require("../workflows/workflows.repository");
const { authorizeCase } = require("../security/caseClient");
const { resolveAssignmentTargets } = require("../security/assignmentTargetClient");
const { HttpError } = require("../errors/HttpError");

function requirePermission(req, permission) {
    if (!req.permissions.includes(permission)) {
        throw new HttpError(403, "AUTHZ_FORBIDDEN", `Missing required permission: ${permission}`);
    }
}

function taskId(req) {
    return req.params.taskId;
}

function caseId(req) {
    return req.params.caseId || req.validatedQuery && req.validatedQuery.caseId ||
        req.validatedBody && req.validatedBody.caseId;
}

function assertBodyCaseMatchesPath(req) {
    if (req.params.caseId && req.validatedBody.caseId !== req.params.caseId) {
        throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
    }
}

function assignmentTargetsFromDefinition(definition) {
    const userIds = [];
    const teamIds = [];
    for (const stage of definition.stages) {
        for (const node of stage.nodes) {
            const rule = node.kind === "task" && node.config && node.config.assigneeRule;
            if (rule && rule.type === "user") {
                userIds.push(rule.id);
            } else if (rule && rule.type === "team") {
                teamIds.push(rule.id);
            }
        }
    }
    return { userIds, teamIds };
}

function createRuntimeController({
    repository = runtimeRepository,
    definitionRepository = workflowsRepository,
    authorizeCaseRecord = authorizeCase,
    validateAssignmentTargets = resolveAssignmentTargets
} = {}) {
    return {
        async createWorkflowInstance(req, res) {
            const requestedCaseId = caseId(req);
            assertBodyCaseMatchesPath(req);
            requirePermission(req, "CASE_UPDATE");
            await authorizeCaseRecord(req, requestedCaseId, "CASE_UPDATE");
            const workflow = await definitionRepository.getWorkflow(req.organizationId, req.validatedBody.workflowId);
            if (workflow.status !== "active") {
                throw new HttpError(409, "WORKFLOW_NOT_ACTIVE", "Only active workflows can be started");
            }
            const definition = await definitionRepository.getVersion(
                req.organizationId,
                workflow.id,
                workflow.version
            );
            const targets = assignmentTargetsFromDefinition(definition);
            await validateAssignmentTargets(req.organizationId, targets);
            const instance = await repository.createWorkflowInstance({
                tenantId: req.organizationId,
                caseId: requestedCaseId,
                workflowId: workflow.id,
                workflowVersion: workflow.version,
                actorId: req.userId
            });
            return res.status(201).json(instance);
        },

        async getWorkflowInstanceForCase(req, res) {
            requirePermission(req, "CASE_READ");
            await authorizeCaseRecord(req, req.params.caseId, "CASE_READ");
            const instance = await repository.getWorkflowInstanceByCase(
                req.organizationId,
                req.params.caseId
            );
            return res.status(200).json(instance);
        },

        async getWorkflowInstance(req, res) {
            const instance = await repository.getWorkflowInstance(
                req.organizationId,
                req.params.instanceId
            );
            requirePermission(req, "CASE_READ");
            await authorizeCaseRecord(req, instance.caseId, "CASE_READ");
            return res.status(200).json(instance);
        },

        async createTask(req, res) {
            const input = req.validatedBody;
            assertBodyCaseMatchesPath(req);
            requirePermission(req, "CASE_UPDATE");
            await authorizeCaseRecord(req, input.caseId, "CASE_UPDATE");
            if (input.assigneeUserId || input.assigneeTeamId) {
                requirePermission(req, "TASK_ASSIGN");
                await validateAssignmentTargets(req.organizationId, {
                    userIds: input.assigneeUserId ? [input.assigneeUserId] : [],
                    teamIds: input.assigneeTeamId ? [input.assigneeTeamId] : []
                });
            }
            const task = await repository.createTask({
                tenantId: req.organizationId,
                caseId: input.caseId,
                actorId: req.userId,
                input
            });
            return res.status(201).json(task);
        },

        async listTasks(req, res) {
            const requestedCaseId = caseId(req);
            requirePermission(req, "CASE_READ");
            await authorizeCaseRecord(req, requestedCaseId, "CASE_READ");
            const { page, size, status } = req.validatedQuery;
            const result = await repository.listTasks({
                tenantId: req.organizationId,
                caseId: requestedCaseId,
                page,
                size,
                status
            });
            return res.status(200).json(result);
        },

        async getTask(req, res) {
            const task = await repository.getTask(req.organizationId, taskId(req));
            requirePermission(req, "CASE_READ");
            await authorizeCaseRecord(req, task.caseId, "CASE_READ");
            return res.status(200).json(task);
        },

        async updateTask(req, res) {
            const existing = await repository.getTask(req.organizationId, taskId(req));
            requirePermission(req, "CASE_UPDATE");
            await authorizeCaseRecord(req, existing.caseId, "CASE_UPDATE");
            const changes = req.validatedBody;
            if (Object.hasOwn(changes, "assigneeUserId") || Object.hasOwn(changes, "assigneeTeamId")) {
                requirePermission(req, "TASK_ASSIGN");
                await validateAssignmentTargets(req.organizationId, {
                    userIds: changes.assigneeUserId ? [changes.assigneeUserId] : [],
                    teamIds: changes.assigneeTeamId ? [changes.assigneeTeamId] : []
                });
            }
            const task = await repository.updateTask({
                tenantId: req.organizationId,
                taskId: taskId(req),
                changes
            });
            return res.status(200).json(task);
        },

        async completeTask(req, res) {
            const existing = await repository.getTask(req.organizationId, taskId(req));
            requirePermission(req, "CASE_UPDATE");
            await authorizeCaseRecord(req, existing.caseId, "CASE_UPDATE");
            const task = await repository.completeTask({
                tenantId: req.organizationId,
                taskId: taskId(req)
            });
            return res.status(200).json(task);
        },

        async deleteTask(req, res) {
            const existing = await repository.getTask(req.organizationId, taskId(req));
            requirePermission(req, "CASE_UPDATE");
            await authorizeCaseRecord(req, existing.caseId, "CASE_UPDATE");
            const task = await repository.deleteTask({
                tenantId: req.organizationId,
                taskId: taskId(req)
            });
            return res.status(200).json(task);
        }
    };
}

module.exports = createRuntimeController();
module.exports.createRuntimeController = createRuntimeController;
