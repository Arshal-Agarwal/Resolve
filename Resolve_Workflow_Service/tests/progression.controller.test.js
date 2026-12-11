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
const { createProgressionController } = require("../src/runtime/progression.controller");

test("lifecycle eligibility endpoint delegates the verified internal request to Workflow runtime", async () => {
    let received;
    const controller = createProgressionController({
        repository: {
            async checkCaseLifecycleEligibility(input) {
                received = input;
                return { eligible: true };
            }
        }
    });
    const req = {
        validatedBody: {
            caseId: "11111111-1111-4111-8111-111111111111",
            organizationId: "22222222-2222-4222-8222-222222222222",
            workflowId: "33333333-3333-4333-8333-333333333333",
            targetLifecycleState: "RESOLVED"
        }
    };
    const res = {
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

    await controller.checkLifecycleEligibility(req, res);

    assert.deepEqual(received, {
        tenantId: req.validatedBody.organizationId,
        caseId: req.validatedBody.caseId,
        workflowId: req.validatedBody.workflowId,
        targetLifecycleState: "RESOLVED"
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { eligible: true });
});

test("stage advancement resolves approvers for the pinned workflow version", async () => {
    let received;
    const roleId = "66666666-6666-4666-8666-666666666666";
    const controller = createProgressionController({
        repository: {
            async getWorkflowInstanceByCase() {
                return {
                    workflowId: "33333333-3333-4333-8333-333333333333",
                    workflowVersion: 4,
                    currentStage: { id: "stage-one" }
                };
            },
            async advanceWorkflowStage(input) {
                received = input;
                return { workflowInstanceId: "44444444-4444-4444-8444-444444444444" };
            }
        },
        definitionRepository: {
            async getVersion(organizationId, workflowId, version) {
                assert.equal(version, 4);
                return {
                    stages: [
                        { id: "stage-one", order: 1, nodes: [] },
                        { id: "stage-two", order: 2, nodes: [] }
                    ]
                };
            }
        },
        getAssignmentTargets: (definition) => {
            assert.deepEqual(definition.stages.map((stage) => stage.id), ["stage-two"]);
            return { userIds: [], teamIds: [], roleReferences: ["reviewer"] };
        },
        validateAssignmentTargets: async () => undefined,
        resolveRoles: async () => new Map([["reviewer", roleId]])
    });
    const req = {
        validatedBody: {
            caseId: "11111111-1111-4111-8111-111111111111",
            organizationId: "22222222-2222-4222-8222-222222222222",
            workflowId: "33333333-3333-4333-8333-333333333333",
            operationId: "77777777-7777-4777-8777-777777777777",
            requestedBy: "55555555-5555-4555-8555-555555555555",
            expectedCaseVersion: 2,
            convictionNote: "The current stage is complete"
        },
        idempotencyKey: "stage-advance-1"
    };
    const res = {
        statusCode: undefined,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };

    await controller.advanceStage(req, res);

    assert.deepEqual(received, {
        tenantId: req.validatedBody.organizationId,
        caseId: req.validatedBody.caseId,
        workflowId: req.validatedBody.workflowId,
        operationId: req.validatedBody.operationId,
        requestedBy: req.validatedBody.requestedBy,
        expectedCaseVersion: 2,
        convictionNote: "The current stage is complete",
        approvalRoleIds: { reviewer: roleId },
        idempotencyKey: req.idempotencyKey
    });
    assert.equal(res.statusCode, 200);
});

test("Case Management can provision a workflow instance with the stored operation identity", async () => {
    let received;
    const controller = createProgressionController({
        repository: {
            async createWorkflowInstance(input) {
                received = input;
                return { workflowInstanceId: "44444444-4444-4444-8444-444444444444" };
            }
        },
        definitionRepository: {
            async getWorkflow() {
                return { id: "33333333-3333-4333-8333-333333333333", version: 2, status: "active" };
            },
            async getVersion() {
                return {
                    stages: [{
                        nodes: [{
                            id: "88888888-8888-4888-8888-888888888888",
                            kind: "approval",
                            config: {
                                approver: { type: "user", id: "99999999-9999-4999-8999-999999999999" },
                                reasonRequired: true
                            }
                        }]
                    }]
                };
            }
        },
        getAssignmentTargets: () => ({
            userIds: ["99999999-9999-4999-8999-999999999999"],
            teamIds: [],
            roleReferences: []
        }),
        validateAssignmentTargets: async () => undefined,
        resolveRoles: async () => []
    });
    const req = {
        validatedBody: {
            caseId: "11111111-1111-4111-8111-111111111111",
            organizationId: "22222222-2222-4222-8222-222222222222",
            workflowId: "33333333-3333-4333-8333-333333333333",
            requestedBy: "55555555-5555-4555-8555-555555555555",
            approvalReasons: {},
            requestId: "request-1",
            traceId: "trace-1"
        },
        idempotencyKey: "case-workflow-instance:tenant:case",
        requestId: "request-1",
        traceId: "trace-1"
    };
    const res = {
        statusCode: undefined,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };

    await controller.provisionWorkflowInstance(req, res);

    assert.deepEqual(received, {
        tenantId: req.validatedBody.organizationId,
        caseId: req.validatedBody.caseId,
        workflowId: req.validatedBody.workflowId,
        workflowVersion: 2,
        actorId: req.validatedBody.requestedBy,
        approvalReasons: {},
        approvalRoleIds: {},
        idempotencyKey: req.idempotencyKey,
        requestId: req.requestId,
        traceId: req.traceId
    });
    assert.equal(res.statusCode, 201);
});
