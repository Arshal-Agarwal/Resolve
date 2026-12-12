const runtimeRepository = require("./runtime.repository");
const workflowsRepository = require("../workflows/workflows.repository");
const { authorizeCase } = require("../security/caseClient");
const { resolveAssignmentTargets } = require("../security/assignmentTargetClient");
const { resolveRoleReferences, isUserAssignedToRole } = require("../security/roleClient");
const { isCaseAssignee: checkCaseAssignee } = require("../security/caseAssignment");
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
    const roleReferences = [];
    for (const stage of definition.stages) {
        for (const node of stage.nodes) {
            const config = node.config || {};
            const rule = node.kind === "task" && config.assigneeRule;
            if (rule && rule.type === "user") {
                userIds.push(rule.id);
            } else if (rule && rule.type === "team") {
                teamIds.push(rule.id);
            } else if (node.kind === "approval") {
                if (!config.approver) {
                    throw new HttpError(409, "APPROVAL_APPROVER_REQUIRED", "Every approval node requires an assigned user or role");
                }
                if (config.approver.type === "user") {
                    userIds.push(config.approver.id);
                } else {
                    roleReferences.push(config.approver.id);
                }
            }
        }
    }
    return { userIds, teamIds, roleReferences };
}

function createRuntimeController({
    repository = runtimeRepository,
    definitionRepository = workflowsRepository,
    authorizeCaseRecord = authorizeCase,
    validateAssignmentTargets = resolveAssignmentTargets,
    resolveRoles = resolveRoleReferences,
    checkRoleMembership = isUserAssignedToRole,
    isCaseAssignee = checkCaseAssignee
} = {}) {
    async function loadAuthorizedApproval(req, approvalId) {
        const reference = await repository.getApprovalReference(req.organizationId, approvalId);
        await authorizeCaseRecord(req, reference.caseId, "CASE_READ");
        return repository.getApproval(req.organizationId, approvalId);
    }

    async function caseIsVisible(req, caseId) {
        try {
            await authorizeCaseRecord(req, caseId, "CASE_READ");
            return true;
        } catch (error) {
            if (error instanceof HttpError && error.status === 404) return false;
            throw error;
        }
    }

    async function decideApproval(req, res, decision) {
        const approval = await loadAuthorizedApproval(req, req.params.approvalId);
        const permission = decision === "approved" ? "APPROVAL_APPROVE" : "APPROVAL_REJECT";
        requirePermission(req, permission);
        let assigned = approval.approverType === "user" &&
            approval.approverId &&
            approval.approverId.toLowerCase() === req.userId.toLowerCase();
        if (approval.approverType === "role") {
            assigned = await checkRoleMembership({
                organizationId: req.organizationId,
                userId: req.userId,
                roleId: approval.approverId
            });
        }
        if (!assigned) {
            throw new HttpError(403, "APPROVAL_NOT_ASSIGNED", "Approval is not assigned to the current user");
        }
        const result = await repository.decideApproval({
            tenantId: req.organizationId,
            approvalId: req.params.approvalId,
            actorId: req.userId,
            decision,
            decisionNote: req.validatedBody.decisionNote,
            idempotencyKey: req.idempotencyKey,
            requestId: req.requestId,
            traceId: req.traceId
        });
        return res.status(200).json(result);
    }

    return {
        async createWorkflowInstance(req, res) {
            const requestedCaseId = caseId(req);
            requirePermission(req, "CASE_UPDATE");
            const caseContext = await authorizeCaseRecord(req, requestedCaseId, "CASE_UPDATE");
            const workflow = await definitionRepository.getWorkflow(req.organizationId, req.validatedBody.workflowId);
            if (!caseContext ||
                !caseContext.workflowId ||
                caseContext.workflowId.toLowerCase() !== workflow.id.toLowerCase()) {
                throw new HttpError(409, "CASE_WORKFLOW_MISMATCH", "Workflow must match the case's assigned workflow");
            }
            if (workflow.status !== "active") {
                throw new HttpError(409, "WORKFLOW_NOT_ACTIVE", "Only active workflows can be started");
            }
            const definition = await definitionRepository.getVersion(
                req.organizationId,
                workflow.id,
                workflow.version
            );
            const targets = assignmentTargetsFromDefinition(definition);
            const reasonEntries = Object.entries(req.validatedBody.approvalReasons)
                .map(([nodeId, reason]) => [nodeId.toLowerCase(), reason]);
            const reasons = new Map(reasonEntries);
            const approvalNodeIds = new Set();
            for (const stage of definition.stages) {
                for (const node of stage.nodes) {
                    if (node.kind !== "approval") {
                        continue;
                    }
                    approvalNodeIds.add(node.id.toLowerCase());
                }
            }
            if (reasonEntries.some(([nodeId]) => !approvalNodeIds.has(nodeId))) {
                throw new HttpError(400, "APPROVAL_REASON_INVALID", "Approval reasons must reference an approval node in the workflow version");
            }
            await validateAssignmentTargets(req.organizationId, {
                userIds: targets.userIds,
                teamIds: targets.teamIds
            });
            const resolvedRoles = await resolveRoles(req.organizationId, targets.roleReferences);
            const approvalRoleIds = Object.fromEntries(resolvedRoles);
            const instance = await repository.createWorkflowInstance({
                tenantId: req.organizationId,
                caseId: requestedCaseId,
                workflowId: workflow.id,
                workflowVersion: workflow.version,
                actorId: req.userId,
                approvalReasons: Object.fromEntries(reasons),
                approvalRoleIds,
                idempotencyKey: req.idempotencyKey,
                requestId: req.requestId,
                traceId: req.traceId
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
            requirePermission(req, "CASE_READ");
            const reference = await repository.getWorkflowInstanceReference(
                req.organizationId,
                req.params.instanceId
            );
            await authorizeCaseRecord(req, reference.caseId, "CASE_READ");
            const instance = await repository.getWorkflowInstance(
                req.organizationId,
                req.params.instanceId
            );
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
                input,
                requestId: req.requestId,
                traceId: req.traceId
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

        async listAssignedTasks(req, res) {
            requirePermission(req, "TASK_READ");
            const { page, size, status } = req.validatedQuery;
            const result = await repository.listAssignedTasks({
                tenantId: req.organizationId,
                assigneeUserId: req.userId,
                page,
                size,
                status
            });
            return res.status(200).json(result);
        },

        async searchTasks(req, res) {
            requirePermission(req, "CASE_READ");
            const { q, page, size, status } = req.validatedQuery;
            const candidateTotal = await repository.countSearchTaskCandidates({
                tenantId: req.organizationId,
                q,
                status
            });
            const firstIndex = page * size;
            const lastIndex = firstIndex + size;
            const visibleCaseIds = new Map();
            const content = [];
            let totalElements = 0;

            for (let offset = 0; offset < candidateTotal; offset += 100) {
                const candidates = await repository.searchTaskBatch({
                    tenantId: req.organizationId,
                    q,
                    status,
                    limit: 100,
                    offset
                });
                if (!candidates.length) break;
                for (const task of candidates) {
                    if (!visibleCaseIds.has(task.caseId)) {
                        visibleCaseIds.set(task.caseId, await caseIsVisible(req, task.caseId));
                    }
                    if (!visibleCaseIds.get(task.caseId)) continue;
                    if (totalElements >= firstIndex && totalElements < lastIndex) content.push(task);
                    totalElements += 1;
                }
            }

            return res.status(200).json({
                content,
                page,
                size,
                totalElements,
                totalPages: Math.ceil(totalElements / size)
            });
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
            requirePermission(req, "TASK_UPDATE");
            if (req.permissions.includes("CASE_UPDATE")) {
                await authorizeCaseRecord(req, existing.caseId, "CASE_UPDATE");
            } else if (existing.assigneeUserId !== req.userId) {
                throw new HttpError(403, "AUTHZ_FORBIDDEN", "Only the assigned user may complete this task");
            }
            const task = await repository.completeTask({
                tenantId: req.organizationId,
                taskId: taskId(req),
                actorId: req.userId,
                requestId: req.requestId,
                traceId: req.traceId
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
        },

        async createApproval(req, res) {
            const input = req.validatedBody;
            requirePermission(req, "APPROVAL_REQUEST");
            const caseContext = await authorizeCaseRecord(req, req.params.caseId, "CASE_READ");
            if (!caseContext) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            let approverId = input.approver.id;
            if (input.approver.type === "user") {
                await validateAssignmentTargets(req.organizationId, {
                    userIds: [approverId],
                    teamIds: []
                });
            } else {
                const resolved = await resolveRoles(req.organizationId, [approverId]);
                approverId = resolved.get(approverId.toLowerCase());
                if (!approverId) {
                    throw new HttpError(400, "WORKFLOW_APPROVER_INVALID", "Approval role is not available in this organization");
                }
            }
            const approval = await repository.createApproval({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                input: {
                    ...input,
                    approver: { type: input.approver.type, id: approverId },
                    expiresAt: input.expiresAt ? new Date(input.expiresAt) : null
                },
                requestId: req.requestId,
                traceId: req.traceId
            });
            return res.status(201).json(approval);
        },

        async listApprovals(req, res) {
            requirePermission(req, "APPROVAL_READ");
            await authorizeCaseRecord(req, req.params.caseId, "CASE_READ");
            const { page, size, status } = req.validatedQuery;
            const result = await repository.listApprovals({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                page,
                size,
                status
            });
            return res.status(200).json(result);
        },

        async approvalSummary(req, res) {
            requirePermission(req, "CASE_READ");
            const counts = await repository.countPendingApprovalsByCase(req.organizationId);
            let pending = 0;
            for (const item of counts) {
                if (await caseIsVisible(req, item.caseId)) pending += item.total;
            }
            return res.status(200).json({ pending });
        },

        async getApproval(req, res) {
            requirePermission(req, "APPROVAL_READ");
            const approval = await loadAuthorizedApproval(req, req.params.approvalId);
            return res.status(200).json(approval);
        },

        async submitApprovalRequest(req, res) {
            const reference = await repository.getApprovalReference(
                req.organizationId,
                req.params.approvalId
            );
            const assigned = await isCaseAssignee({
                organizationId: req.organizationId,
                userId: req.userId,
                caseId: reference.caseId,
                accessToken: req.accessToken
            });
            if (!assigned) {
                throw new HttpError(403, "APPROVAL_CASE_ASSIGNMENT_REQUIRED", "Only users assigned to this case may submit approval details");
            }
            const submission = await repository.createApprovalSubmission({
                tenantId: req.organizationId,
                approvalId: req.params.approvalId,
                requesterUserId: req.userId,
                requestText: req.validatedBody.requestText
            });
            return res.status(201).json(submission);
        },

        async approveApproval(req, res) {
            return decideApproval(req, res, "approved");
        },

        async rejectApproval(req, res) {
            return decideApproval(req, res, "rejected");
        },

        async requestApprovalChanges(req, res) {
            return decideApproval(req, res, "changes_requested");
        }
    };
}

module.exports = createRuntimeController();
module.exports.createRuntimeController = createRuntimeController;
module.exports.assignmentTargetsFromDefinition = assignmentTargetsFromDefinition;
