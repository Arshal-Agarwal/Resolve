const { createHash } = require("node:crypto");
const repository = require("./cases.repository");
const casesService = require("./cases.service");
const { toCaseResponse, toCaseIntegrationContext } = require("./caseMapper");
const recordAuthorization = require("../middleware/recordAuthorization");
const { getExpectedVersion } = require("./cases.validation");
const { HttpError } = require("../errors/HttpError");
const { resolveAssignmentTargets: resolveAssignmentTargetsClient } = require("../security/assignmentTargetClient");
const { advanceWorkflowStage, assertLifecycleTransitionEligible } = require("../security/workflowClient");
const { transitionPermission, requiresWorkflowGate } = require("./caseLifecycle");

const assignmentFields = new Set([
    "ownerUserId",
    "assignedUserIds",
    "assignedTeamIds",
    "assignedRoleIds",
    "relatedUserIds",
    "relatedRoleIds"
]);

function hasAssignmentChanges(body) {
    return Object.keys(body).some((field) => assignmentFields.has(field));
}

function hasRestrictedAssignmentChanges(body, actorId) {
    const { ownerUserId, ...otherFields } = body;
    return hasAssignmentChanges(otherFields) ||
        Boolean(ownerUserId && ownerUserId.toLowerCase() !== actorId.toLowerCase());
}

function stableStringify(value) {
    if (Array.isArray(value)) {
        return `[${value.map(stableStringify).join(",")}]`;
    }
    if (value && typeof value === "object") {
        return `{${Object.keys(value).sort().map((key) =>
            `${JSON.stringify(key)}:${stableStringify(value[key])}`
        ).join(",")}}`;
    }
    return JSON.stringify(value);
}

function requireAssignmentPermission(req) {
    if (!req.permissions.includes("CASE_ASSIGN")) {
        throw new HttpError(403, "AUTHZ_FORBIDDEN", "Missing required permission: CASE_ASSIGN");
    }
}

function sendCase(res, status, item) {
    res.set("ETag", `"${item.version}"`);
    return res.status(status).json(item);
}

function idempotencyKey(req) {
    const key = req.get("idempotency-key");
    if (!key || !key.trim() || key.length > 255) {
        throw new HttpError(
            400,
            key ? "CASE_VALIDATION_ERROR" : "IDEMPOTENCY_KEY_REQUIRED",
            key ? "Idempotency-Key must contain 1 to 255 characters" : "Idempotency-Key header is required",
            key ? [{ field: "Idempotency-Key", code: "INVALID_VALUE", message: "Idempotency-Key must contain 1 to 255 characters" }] : undefined
        );
    }
    return key;
}

function createCasesController({
    casesRepository,
    service,
    authorizeRecord,
    getExpectedCaseVersion,
    resolveAssignmentTargets = resolveAssignmentTargetsClient,
    workflowClient = { advanceWorkflowStage, assertLifecycleTransitionEligible }
}) {
    async function setCaseBlocked(req, res, blocked) {
        if (!req.permissions.includes("CASE_BLOCK")) {
            throw new HttpError(403, "AUTHZ_FORBIDDEN", "Missing required permission: CASE_BLOCK");
        }
        const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
        if (!record || !(await authorizeRecord(req, record, "CASE_BLOCK"))) {
            throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        }
        const updated = await casesRepository.setCaseBlocked({
            tenantId: req.organizationId,
            caseId: req.params.caseId,
            actorId: req.userId,
            expectedVersion: getExpectedCaseVersion(req),
            blocked,
            reason: blocked ? req.validatedBody.reason : undefined,
            requestId: req.requestId,
            traceId: req.traceId
        });
        return sendCase(res, 200, updated);
    }

    return {
        async createCase(req, res) {
            if (hasRestrictedAssignmentChanges(req.validatedBody, req.userId)) {
                requireAssignmentPermission(req);
            }
            const key = idempotencyKey(req);
            const fingerprint = createHash("sha256")
                .update(stableStringify(req.validatedBody))
                .digest("hex");
            const previous = await casesRepository.findIdempotentCreate({
                tenantId: req.organizationId,
                idempotencyKey: key,
                requestFingerprint: fingerprint
            });
            if (previous) {
                return sendCase(res, previous.statusCode, previous.case);
            }
            const caseData = await resolveAssignmentTargets(req.organizationId, {
                ...req.validatedBody,
                ownerUserId: req.validatedBody.ownerUserId || req.userId
            });
            const result = await casesRepository.createCase({
                tenantId: req.organizationId,
                actorId: req.userId,
                caseData,
                idempotencyKey: key,
                requestFingerprint: fingerprint,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return sendCase(res, result.statusCode, result.case);
        },

        async listCases(req, res) {
            const { page, size, ...filters } = req.validatedQuery;
            const result = await service.listCases({
                req,
                tenantId: req.organizationId,
                filters,
                page,
                size
            });
            return res.status(200).json({
                ...result,
                content: result.content.map(toCaseResponse)
            });
        },

        async getDashboardSummary(req, res) {
            const summary = await service.getDashboardSummary({
                req,
                tenantId: req.organizationId
            });
            return res.status(200).json(summary);
        },

        async getCase(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            if (!(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            return sendCase(res, 200, toCaseResponse(record));
        },

        async updateCase(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_UPDATE"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }

            const updated = await casesRepository.updateCase({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                expectedVersion: getExpectedCaseVersion(req),
                changes: req.validatedBody,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return sendCase(res, 200, updated);
        },

        async archiveCase(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_ARCHIVE"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }

            const archived = await casesRepository.archiveCase({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                expectedVersion: getExpectedCaseVersion(req),
                requestId: req.requestId,
                traceId: req.traceId
            });
            return sendCase(res, 200, archived);
        },

        async updateAssignments(req, res) {
            requireAssignmentPermission(req);
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_ASSIGN"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const expectedVersion = getExpectedCaseVersion(req);
            if (record.version !== expectedVersion) {
                throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                    currentVersion: record.version
                });
            }
            const changes = await resolveAssignmentTargets(req.organizationId, req.validatedBody);
            const updated = await casesRepository.updateAssignments({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                expectedVersion,
                changes,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return sendCase(res, 200, updated);
        },

        async transitionCase(req, res) {
            const targetLifecycleState = req.validatedBody.targetLifecycleState;
            const permission = transitionPermission(targetLifecycleState);
            if (!req.permissions.includes(permission)) {
                throw new HttpError(403, "AUTHZ_FORBIDDEN", `Missing required permission: ${permission}`);
            }
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, permission))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            if (requiresWorkflowGate(targetLifecycleState)) {
                if (!record.workflowId) {
                    throw new HttpError(409, "CASE_WORKFLOW_REQUIRED", "Assign a workflow before entering this lifecycle state");
                }
                await workflowClient.assertLifecycleTransitionEligible({
                    caseId: req.params.caseId,
                    workflowId: record.workflowId,
                    organizationId: req.organizationId,
                    targetLifecycleState
                });
            }
            const updated = await casesRepository.transitionCase({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                expectedVersion: getExpectedCaseVersion(req),
                targetLifecycleState: req.validatedBody.targetLifecycleState,
                reason: req.validatedBody.reason,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return sendCase(res, 200, updated);
        },

        async blockCase(req, res) {
            return setCaseBlocked(req, res, true);
        },

        async unblockCase(req, res) {
            return setCaseBlocked(req, res, false);
        },

        async addComment(req, res) {
            if (!req.permissions.includes("CASE_UPDATE")) {
                throw new HttpError(403, "AUTHZ_FORBIDDEN", "Missing required permission: CASE_UPDATE");
            }
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_UPDATE"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const comment = await casesRepository.addComment({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                body: req.validatedBody.body,
                parentId: req.validatedBody.parentId,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return res.status(201).json(comment);
        },

        async listComments(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const { page, size } = req.validatedCommentsQuery;
            const result = await casesRepository.listComments({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                limit: size,
                offset: page * size
            });
            return res.status(200).json({
                ...result,
                page,
                size,
                totalPages: Math.ceil(result.totalElements / size)
            });
        },

        async listStatusHistory(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const { page, size } = req.validatedHistoryQuery;
            const result = await casesRepository.listStatusHistory({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                limit: size,
                offset: page * size
            });
            return res.status(200).json({
                ...result,
                page,
                size,
                totalPages: Math.ceil(result.totalElements / size)
            });
        },

        async listAssignmentHistory(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const { page, size } = req.validatedHistoryQuery;
            const result = await casesRepository.listAssignmentHistory({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                limit: size,
                offset: page * size
            });
            return res.status(200).json({
                ...result,
                page,
                size,
                totalPages: Math.ceil(result.totalElements / size)
            });
        },

        async advanceWorkflowStage(req, res) {
            if (!req.permissions.includes("CASE_UPDATE")) {
                throw new HttpError(403, "AUTHZ_FORBIDDEN", "Missing required permission: CASE_UPDATE");
            }
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_UPDATE"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const key = idempotencyKey(req);
            const requestBody = {
                convictionNote: req.validatedBody.convictionNote,
                expectedVersion: getExpectedCaseVersion(req)
            };
            const requestFingerprint = createHash("sha256")
                .update(stableStringify(requestBody))
                .digest("hex");
            const command = await casesRepository.beginWorkflowAdvance({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                actorId: req.userId,
                expectedVersion: requestBody.expectedVersion,
                idempotencyKey: key,
                requestFingerprint,
                convictionNote: requestBody.convictionNote,
                requestId: req.requestId,
                traceId: req.traceId
            });
            if (command.completed) {
                return res.status(200).json(command.response);
            }
            if (command.failed) {
                throw new HttpError(
                    command.response.status,
                    command.response.code,
                    command.response.message
                );
            }
            let workflowResult;
            try {
                workflowResult = await workflowClient.advanceWorkflowStage({
                    operationId: command.operationId,
                    workflowId: command.workflowId,
                    caseId: req.params.caseId,
                    organizationId: req.organizationId,
                    actorId: req.userId,
                    expectedVersion: requestBody.expectedVersion,
                    convictionNote: requestBody.convictionNote,
                    idempotencyKey: key
                });
            } catch (error) {
                if (error.code === "WORKFLOW_STAGE_ADVANCE_REJECTED") {
                    await casesRepository.failWorkflowAdvance({
                        tenantId: req.organizationId,
                        caseId: req.params.caseId,
                        idempotencyKey: key,
                        operationId: command.operationId,
                        failure: {
                            status: error.status,
                            code: error.code,
                            message: error.message
                        }
                    });
                }
                throw error;
            }
            const result = await casesRepository.completeWorkflowAdvance({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                idempotencyKey: key,
                operationId: command.operationId,
                workflowResult,
                requestId: req.requestId,
                traceId: req.traceId
            });
            return res.status(200).json(result);
        },

        async listCaseHistory(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const page = req.validatedHistoryQuery.page;
            const size = req.validatedHistoryQuery.size;
            const result = await casesRepository.listHistory({
                tenantId: req.organizationId,
                caseId: req.params.caseId,
                limit: size,
                offset: page * size
            });
            return res.status(200).json({
                ...result,
                page,
                size,
                totalPages: Math.ceil(result.totalElements / size)
            });
        },

        async getAuthorizationContext(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            return res.status(200).json(toCaseIntegrationContext(record));
        },

        async checkCaseReadAccess(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record) {
                return res.status(200).json({ allowed: false });
            }
            const allowed = await authorizeRecord(req, record, "CASE_READ");
            return res.status(200).json({ allowed });
        },

        async getWorkflowInstanceProvisioning(req, res) {
            const record = await casesRepository.findCase(req.organizationId, req.params.caseId);
            if (!record || !(await authorizeRecord(req, record, "CASE_READ"))) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            const provisioning = await casesRepository.getWorkflowInstanceProvisioning({
                tenantId: req.organizationId,
                caseId: req.params.caseId
            });
            return res.status(200).json(provisioning || { state: "NOT_REQUIRED" });
        }
    };
}

module.exports = createCasesController({
    casesRepository: repository,
    service: casesService,
    authorizeRecord: recordAuthorization.authorizeRecord,
    getExpectedCaseVersion: getExpectedVersion
});
module.exports.createCasesController = createCasesController;
module.exports.stableStringify = stableStringify;
