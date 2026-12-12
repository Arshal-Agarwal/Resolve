process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://workflow:workflow@localhost:5432/workflow";
process.env.JWT_JWKS_URL = process.env.JWT_JWKS_URL || "http://localhost:4001/.well-known/jwks.json";
process.env.JWT_ISSUER = process.env.JWT_ISSUER || "resolve-authentication-service";
process.env.REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || "http://localhost:4300";
process.env.USER_TEAM_SERVICE_URL = process.env.USER_TEAM_SERVICE_URL || "http://localhost:8080";
process.env.CASE_MANAGEMENT_SERVICE_URL = process.env.CASE_MANAGEMENT_SERVICE_URL || "http://localhost:3002";
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || "test-internal-service-token-at-least-32";
process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || "test-internal-jwt-secret-at-least-32-chars";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createRuntimeController } = require("../src/runtime/runtime.controller");
const { HttpError } = require("../src/errors/HttpError");

const caseId = "11111111-1111-4111-8111-111111111111";
const workflowId = "22222222-2222-4222-8222-222222222222";
const otherWorkflowId = "33333333-3333-4333-8333-333333333333";

function request() {
    return {
        params: { caseId },
        validatedBody: { workflowId, approvalReasons: {} },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        idempotencyKey: "workflow-instance-request",
        permissions: ["CASE_UPDATE"]
    };
}

function response() {
    return {
        statusCode: undefined,
        body: undefined,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

function dependencies(assignedWorkflowId) {
    let instanceCreated = false;
    return {
        wasInstanceCreated: () => instanceCreated,
        controller: createRuntimeController({
            authorizeCaseRecord: async () => ({ workflowId: assignedWorkflowId }),
            definitionRepository: {
                async getWorkflow() {
                    return { id: workflowId, status: "active", version: 1 };
                },
                async getVersion() {
                    return { stages: [] };
                }
            },
            validateAssignmentTargets: async () => undefined,
            repository: {
                async createWorkflowInstance() {
                    instanceCreated = true;
                    return { id: "instance-id", workflowId };
                }
            }
        })
    };
}

test("workflow instances must use the case's assigned workflow", async () => {
    const mismatch = dependencies(otherWorkflowId);
    await assert.rejects(mismatch.controller.createWorkflowInstance(request(), response()), {
        status: 409,
        code: "CASE_WORKFLOW_MISMATCH"
    });
    assert.equal(mismatch.wasInstanceCreated(), false);

    const matching = dependencies(workflowId);
    const res = response();
    await matching.controller.createWorkflowInstance(request(), res);
    assert.equal(matching.wasInstanceCreated(), true);
    assert.equal(res.statusCode, 201);
});

test("workflow instance creation defers gate requests without requiring case-creation reasons", async () => {
    const approvalNodeId = "99999999-9999-4999-8999-999999999999";
    const roleId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const createCalls = [];
    const controller = createRuntimeController({
        authorizeCaseRecord: async () => ({ workflowId }),
        definitionRepository: {
            async getWorkflow() {
                return { id: workflowId, status: "active", version: 1 };
            },
            async getVersion() {
                return {
                    stages: [{
                        nodes: [{
                            id: approvalNodeId,
                            kind: "approval",
                            config: {
                                approver: { type: "role", id: "approval-manager" },
                                reasonRequired: true
                            }
                        }]
                    }]
                };
            }
        },
        validateAssignmentTargets: async () => undefined,
        resolveRoles: async () => new Map([["approval-manager", roleId]]),
        repository: {
            async createWorkflowInstance(input) {
                createCalls.push(input);
                return { id: "instance-id", workflowId };
            }
        }
    });
    const req = request();
    req.validatedBody.approvalReasons = { [approvalNodeId]: "Review the investigation" };
    const res = response();
    await controller.createWorkflowInstance(req, res);
    assert.equal(createCalls[0].approvalReasons[approvalNodeId], "Review the investigation");
    assert.equal(createCalls[0].approvalRoleIds["approval-manager"], roleId);
    assert.equal(createCalls[0].idempotencyKey, req.idempotencyKey);

    req.validatedBody.approvalReasons = {};
    await controller.createWorkflowInstance(req, response());
    assert.deepEqual(createCalls[1].approvalReasons, {});
});

test("approval decisions require the assigned user or role", async () => {
    const approvalId = "66666666-6666-4666-8666-666666666666";
    const approverId = "77777777-7777-4777-8777-777777777777";
    let decisionCount = 0;
    const controller = createRuntimeController({
        authorizeCaseRecord: async () => ({ id: caseId }),
        repository: {
            async getApprovalReference() {
                return { caseId };
            },
            async getApproval() {
                return {
                    id: approvalId,
                    caseId,
                    approverType: "user",
                    approverId
                };
            },
            async decideApproval(input) {
                decisionCount += 1;
                return { id: approvalId, status: input.decision };
            }
        }
    });
    const req = {
        params: { approvalId },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "88888888-8888-4888-8888-888888888888",
        permissions: ["CASE_READ", "APPROVAL_APPROVE"],
        validatedBody: { decisionNote: "Reviewed" },
        idempotencyKey: "approval-decision-1"
    };
    await assert.rejects(controller.approveApproval(req, response()), {
        status: 403,
        code: "APPROVAL_NOT_ASSIGNED"
    });
    assert.equal(decisionCount, 0);

    req.userId = approverId;
    const res = response();
    await controller.approveApproval(req, res);
    assert.equal(decisionCount, 1);
    assert.equal(res.body.status, "approved");
});

test("approval requests persist the requester and canonical role assignment", async () => {
    const roleId = "77777777-7777-4777-8777-777777777777";
    let created;
    const controller = createRuntimeController({
        authorizeCaseRecord: async () => ({ id: caseId }),
        resolveRoles: async () => new Map([["approval-manager", roleId]]),
        repository: {
            async createApproval(input) {
                created = input;
                return { id: "approval-id", requestedBy: input.actorId };
            }
        }
    });
    const req = {
        params: { caseId },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: ["APPROVAL_REQUEST"],
        validatedBody: {
            workflowInstanceId: "88888888-8888-4888-8888-888888888888",
            stageId: "99999999-9999-4999-8999-999999999999",
            title: "Manager approval",
            approver: { type: "role", id: "approval-manager" },
            reason: "Review the case"
        }
    };
    const res = response();
    await controller.createApproval(req, res);
    assert.equal(created.actorId, req.userId);
    assert.equal(created.input.approver.id, roleId);
    assert.equal(res.statusCode, 201);
});

test("assigned case members can submit approval details without approval-request permission", async () => {
    const approvalId = "66666666-6666-4666-8666-666666666666";
    let submission;
    const controller = createRuntimeController({
        isCaseAssignee: async (input) => {
            assert.deepEqual(input, {
                organizationId: "44444444-4444-4444-8444-444444444444",
                userId: "55555555-5555-4555-8555-555555555555",
                caseId,
                accessToken: "verified-token"
            });
            return true;
        },
        repository: {
            async getApprovalReference() {
                return { caseId };
            },
            async createApprovalSubmission(input) {
                submission = input;
                return { id: "submission-id", requestText: input.requestText };
            }
        }
    });
    const req = {
        params: { approvalId },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: [],
        accessToken: "verified-token",
        validatedBody: { requestText: "Please review the attached evidence." }
    };
    const res = response();
    await controller.submitApprovalRequest(req, res);
    assert.deepEqual(submission, {
        tenantId: req.organizationId,
        approvalId,
        requesterUserId: req.userId,
        requestText: req.validatedBody.requestText
    });
    assert.equal(res.statusCode, 201);
});

test("unassigned users cannot submit approval details", async () => {
    let submissionCreated = false;
    const controller = createRuntimeController({
        isCaseAssignee: async () => false,
        repository: {
            async getApprovalReference() {
                return { caseId };
            },
            async createApprovalSubmission() {
                submissionCreated = true;
            }
        }
    });
    const req = {
        params: { approvalId: "66666666-6666-4666-8666-666666666666" },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: [],
        validatedBody: { requestText: "Please review the attached evidence." }
    };
    await assert.rejects(controller.submitApprovalRequest(req, response()), {
        status: 403,
        code: "APPROVAL_CASE_ASSIGNMENT_REQUIRED"
    });
    assert.equal(submissionCreated, false);
});

test("only the assigned approver can request changes with feedback", async () => {
    const approvalId = "66666666-6666-4666-8666-666666666666";
    const approverId = "55555555-5555-4555-8555-555555555555";
    let decision;
    const controller = createRuntimeController({
        authorizeCaseRecord: async () => ({ id: caseId }),
        repository: {
            async getApprovalReference() {
                return { caseId };
            },
            async getApproval() {
                return {
                    id: approvalId,
                    approverType: "user",
                    approverId
                };
            },
            async decideApproval(input) {
                decision = input;
                return { id: approvalId, status: input.decision };
            }
        }
    });
    const req = {
        params: { approvalId },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: approverId,
        permissions: ["APPROVAL_REJECT", "CASE_READ"],
        validatedBody: { decisionNote: "Please attach the updated report." },
        idempotencyKey: "request-updates-1"
    };
    const res = response();
    await controller.requestApprovalChanges(req, res);
    assert.deepEqual(decision, {
        tenantId: req.organizationId,
        approvalId,
        actorId: approverId,
        decision: "changes_requested",
        decisionNote: req.validatedBody.decisionNote,
        idempotencyKey: req.idempotencyKey,
        requestId: undefined,
        traceId: undefined
    });
    assert.equal(res.body.status, "changes_requested");

    req.userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await assert.rejects(controller.requestApprovalChanges(req, response()), {
        code: "APPROVAL_NOT_ASSIGNED"
    });
});

test("role-based approval decisions check current RBAC role membership", async () => {
    const approvalId = "66666666-6666-4666-8666-666666666666";
    const roleId = "77777777-7777-4777-8777-777777777777";
    let membershipChecked = false;
    const controller = createRuntimeController({
        authorizeCaseRecord: async () => ({ id: caseId }),
        checkRoleMembership: async ({ roleId: checkedRoleId }) => {
            membershipChecked = true;
            return checkedRoleId === roleId;
        },
        repository: {
            async getApprovalReference() {
                return { caseId };
            },
            async getApproval() {
                return { id: approvalId, caseId, approverType: "role", approverId: roleId };
            },
            async decideApproval(input) {
                return { id: approvalId, status: input.decision };
            }
        }
    });
    const req = {
        params: { approvalId },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "88888888-8888-4888-8888-888888888888",
        permissions: ["CASE_READ", "APPROVAL_REJECT"],
        validatedBody: { decisionNote: "Not approved" },
        idempotencyKey: "approval-decision-2"
    };
    const res = response();
    await controller.rejectApproval(req, res);
    assert.equal(membershipChecked, true);
    assert.equal(res.body.status, "rejected");
});

test("global task search filters unauthorized cases before paging and totals", async () => {
    const hiddenCaseId = "99999999-9999-4999-8999-999999999999";
    const tasks = [
        { id: "task-1", caseId },
        { id: "task-2", caseId },
        { id: "task-hidden", caseId: hiddenCaseId },
        { id: "task-3", caseId: otherWorkflowId }
    ];
    const controller = createRuntimeController({
        authorizeCaseRecord: async (_req, requestedCaseId) => {
            if (requestedCaseId === hiddenCaseId) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            return { id: requestedCaseId };
        },
        repository: {
            async countSearchTaskCandidates() { return tasks.length; },
            async searchTaskBatch() { return tasks; }
        }
    });
    const req = {
        organizationId: "44444444-4444-4444-8444-444444444444",
        permissions: ["CASE_READ"],
        validatedQuery: { q: "review", page: 0, size: 2 }
    };

    const res = response();
    await controller.searchTasks(req, res);
    assert.deepEqual(res.body.content.map((task) => task.id), ["task-1", "task-2"]);
    assert.equal(res.body.totalElements, 3);
    assert.equal(res.body.totalPages, 2);

    req.validatedQuery.page = 1;
    const secondPage = response();
    await controller.searchTasks(req, secondPage);
    assert.deepEqual(secondPage.body.content.map((task) => task.id), ["task-3"]);
    assert.equal(secondPage.body.totalElements, 3);
});

test("assigned task listing is scoped to the authenticated user and tenant", async () => {
    let received;
    const controller = createRuntimeController({
        repository: {
            async listAssignedTasks(input) {
                received = input;
                return { content: [{ id: "assigned-task" }], page: 0, size: 20, totalElements: 1, totalPages: 1 };
            }
        }
    });
    const req = {
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: ["TASK_READ"],
        validatedQuery: { page: 0, size: 20 }
    };
    const res = response();

    await controller.listAssignedTasks(req, res);

    assert.deepEqual(received, {
        tenantId: req.organizationId,
        assigneeUserId: req.userId,
        page: 0,
        size: 20,
        status: undefined
    });
    assert.equal(res.body.content[0].id, "assigned-task");
});

test("a task assignee can complete their task without CASE_UPDATE", async () => {
    let completedTaskId;
    const controller = createRuntimeController({
        repository: {
            async getTask() {
                return { id: "assigned-task", caseId, assigneeUserId: request().userId };
            },
            async completeTask(input) {
                completedTaskId = input.taskId;
                return { id: input.taskId, status: "completed" };
            }
        }
    });
    const req = {
        params: { taskId: "assigned-task" },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: ["TASK_UPDATE"]
    };
    const res = response();

    await controller.completeTask(req, res);

    assert.equal(completedTaskId, "assigned-task");
    assert.equal(res.body.status, "completed");
});

test("a user without CASE_UPDATE cannot complete someone else's task", async () => {
    const controller = createRuntimeController({
        repository: {
            async getTask() {
                return { id: "assigned-task", caseId, assigneeUserId: "different-user" };
            },
            async completeTask() {
                assert.fail("task must not be completed");
            }
        }
    });
    const req = {
        params: { taskId: "assigned-task" },
        organizationId: "44444444-4444-4444-8444-444444444444",
        userId: "55555555-5555-4555-8555-555555555555",
        permissions: ["TASK_UPDATE"]
    };

    await assert.rejects(controller.completeTask(req, response()), {
        status: 403,
        code: "AUTHZ_FORBIDDEN"
    });
});

test("approval summary counts only visible cases", async () => {
    const hiddenCaseId = "99999999-9999-4999-8999-999999999999";
    const controller = createRuntimeController({
        authorizeCaseRecord: async (_req, requestedCaseId) => {
            if (requestedCaseId === hiddenCaseId) {
                throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
            }
            return { id: requestedCaseId };
        },
        repository: {
            async countPendingApprovalsByCase() {
                return [
                    { caseId, total: 2 },
                    { caseId: hiddenCaseId, total: 50 }
                ];
            }
        }
    });
    const req = {
        organizationId: "44444444-4444-4444-8444-444444444444",
        permissions: ["CASE_READ"]
    };
    const res = response();
    await controller.approvalSummary(req, res);
    assert.deepEqual(res.body, { pending: 2 });
});
