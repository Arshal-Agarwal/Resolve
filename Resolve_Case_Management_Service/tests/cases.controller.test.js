process.env.DATABASE_URL = "postgresql://case:case@localhost:5432/case";
process.env.JWT_JWKS_URL = "http://localhost:4001/.well-known/jwks.json";
process.env.JWT_ISSUER = "resolve-authentication-service";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.INTERNAL_SERVICE_TOKEN = "test-internal-service-token-at-least-32";
process.env.INTERNAL_JWT_SECRET = "test-internal-jwt-secret-at-least-32-characters";
process.env.RBAC_SERVICE_URL = "http://localhost:4300";
process.env.USER_TEAM_SERVICE_URL = "http://localhost:8080";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createCasesController, stableStringify } = require("../src/cases/cases.controller");

function response() {
    return {
        statusCode: undefined,
        headers: {},
        body: undefined,
        set(name, value) {
            this.headers[name.toLowerCase()] = value;
            return this;
        },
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

function request({ body = {}, permissions = ["CASE_CREATE"], key = "request-1", ifMatch = "1" } = {}) {
    return {
        validatedBody: body,
        organizationId: "22222222-2222-4222-8222-222222222222",
        userId: "11111111-1111-4111-8111-111111111111",
        params: { caseId: "33333333-3333-4333-8333-333333333333" },
        requestId: "request-id",
        traceId: "trace-id",
        permissions,
        get(name) {
            if (name.toLowerCase() === "idempotency-key") return key;
            if (name.toLowerCase() === "if-match") return ifMatch;
            return undefined;
        }
    };
}

test("canonical idempotency serialization ignores JSON object key order", () => {
    assert.equal(
        stableStringify({ title: "Case", nested: { a: 1, b: 2 } }),
        stableStringify({ nested: { b: 2, a: 1 }, title: "Case" })
    );
});

test("internal case read authorization returns concealed denial for an unknown case", async () => {
    const controller = createCasesController({
        casesRepository: { async findCase() { return null; } },
        service: {},
        authorizeRecord: async () => { throw new Error("must not authorize missing case"); },
        getExpectedCaseVersion: () => 1
    });
    const res = response();

    await controller.checkCaseReadAccess(request(), res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { allowed: false });
});

test("create sends canonical request fingerprint and returns case ETag", async () => {
    let received;
    const controller = createCasesController({
        casesRepository: {
            async findIdempotentCreate() { return null; },
            async createCase(input) {
                received = input;
                return {
                    statusCode: 201,
                    case: { id: "case-id", version: 1 }
                };
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        async resolveAssignmentTargets(tenantId, body) {
            assert.equal(tenantId, req.organizationId);
            assert.equal(body.ownerUserId, req.userId);
            return body;
        }
    });
    const req = request({ body: { title: "Case", priority: "HIGH" } });
    const res = response();

    await controller.createCase(req, res);

    assert.equal(received.tenantId, req.organizationId);
    assert.equal(received.actorId, req.userId);
    assert.match(received.requestFingerprint, /^[a-f0-9]{64}$/);
    assert.equal(res.statusCode, 201);
    assert.equal(res.headers.etag, '"1"');
});

test("case creator is the default owner without requiring assignment permission", async () => {
    let received;
    const controller = createCasesController({
        casesRepository: {
            async findIdempotentCreate() { return null; },
            async createCase(input) {
                received = input.caseData;
                return { statusCode: 201, case: { id: "case-id", version: 1 } };
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        async resolveAssignmentTargets(tenantId, body) {
            assert.equal(tenantId, request().organizationId);
            return body;
        }
    });

    await controller.createCase(
        request({ body: { title: "Creator-owned case" } }),
        response()
    );

    assert.equal(received.ownerUserId, request().userId);
});

test("case assignment to another person or team still requires CASE_ASSIGN", async () => {
    const controller = createCasesController({
        casesRepository: {
            async findIdempotentCreate() { return null; },
            async createCase() {
                throw new Error("Assignment must be rejected before persistence");
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1
    });

    await assert.rejects(controller.createCase(
        request({
            body: {
                title: "Assigned case",
                assignedTeamIds: ["44444444-4444-4444-8444-444444444444"]
            }
        }),
        response()
    ), { status: 403, code: "AUTHZ_FORBIDDEN" });
});

test("idempotent create replay bypasses changed assignment-target state", async () => {
    let resolved = false;
    const previousCase = { id: "original-case", version: 1 };
    const controller = createCasesController({
        casesRepository: {
            async findIdempotentCreate() {
                return { replayed: true, statusCode: 201, case: previousCase };
            },
            async createCase() {
                throw new Error("A replay must not attempt a second insert");
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        async resolveAssignmentTargets() {
            resolved = true;
            throw new Error("Assignment lookup must not block a completed replay");
        }
    });
    const res = response();

    await controller.createCase(request({
        permissions: ["CASE_CREATE", "CASE_ASSIGN"],
        body: { title: "Case", assignedUserIds: ["44444444-4444-4444-8444-444444444444"] }
    }), res);

    assert.equal(resolved, false);
    assert.equal(res.body, previousCase);
    assert.equal(res.statusCode, 201);
});

test("assignment writes require CASE_ASSIGN before persistence", async () => {
    let persisted = false;
    const controller = createCasesController({
        casesRepository: {
            async findIdempotentCreate() { return null; },
            async createCase() {
                persisted = true;
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1
    });

    await assert.rejects(controller.createCase(
        request({ body: { title: "Case", assignedUserIds: [] } }),
        response()
    ), { status: 403, code: "AUTHZ_FORBIDDEN" });
    assert.equal(persisted, false);
});

test("assignment updates require record access and persist validated references optimistically", async () => {
    let updateInput;
    let resolvedTenant;
    let authorizedPermission;
    const controller = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id", version: 1 }; },
            async updateAssignments(input) {
                updateInput = input;
                return { id: "case-id", version: 2 };
            }
        },
        service: {},
        async authorizeRecord(req, record, permission) {
            authorizedPermission = permission;
            return true;
        },
        getExpectedCaseVersion: () => 1,
        async resolveAssignmentTargets(tenantId, body) {
            resolvedTenant = tenantId;
            return body;
        }
    });
    const req = request({
        permissions: ["CASE_ASSIGN"],
        body: { assignedUserIds: ["44444444-4444-4444-8444-444444444444"] }
    });
    const res = response();

    await controller.updateAssignments(req, res);

    assert.equal(authorizedPermission, "CASE_ASSIGN");
    assert.equal(resolvedTenant, req.organizationId);
    assert.equal(updateInput.expectedVersion, 1);
    assert.deepEqual(updateInput.changes, req.validatedBody);
    assert.equal(res.headers.etag, '"2"');
});

test("lifecycle changes select action permissions and fail before persistence when unauthorized", async () => {
    let persisted = false;
    const controller = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id" }; },
            async transitionCase() { persisted = true; }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1
    });
    await assert.rejects(controller.transitionCase(
        request({ permissions: ["CASE_UPDATE"], body: { targetLifecycleState: "REOPENED" } }),
        response()
    ), { status: 403, code: "AUTHZ_FORBIDDEN" });
    assert.equal(persisted, false);
});

test("gated lifecycle transitions require Workflow eligibility before Case persistence", async () => {
    let eligibilityInput;
    let persisted = false;
    const controller = createCasesController({
        casesRepository: {
            async findCase() {
                return { id: "case-id", workflowId: "workflow-id" };
            },
            async transitionCase() {
                persisted = true;
                return { id: "case-id", version: 2 };
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async assertLifecycleTransitionEligible(input) {
                eligibilityInput = input;
            },
            async advanceWorkflowStage() {}
        }
    });
    const req = request({
        permissions: ["CASE_UPDATE"],
        body: { targetLifecycleState: "REVIEW" }
    });

    await controller.transitionCase(req, response());

    assert.deepEqual(eligibilityInput, {
        caseId: req.params.caseId,
        workflowId: "workflow-id",
        organizationId: req.organizationId,
        targetLifecycleState: "REVIEW"
    });
    assert.equal(persisted, true);
});

test("Workflow ineligibility fails closed for gated transitions", async () => {
    let persisted = false;
    const controller = createCasesController({
        casesRepository: {
            async findCase() {
                return { id: "case-id", workflowId: "workflow-id" };
            },
            async transitionCase() {
                persisted = true;
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async assertLifecycleTransitionEligible() {
                throw { status: 409, code: "WORKFLOW_REQUIRED_TASKS_INCOMPLETE" };
            },
            async advanceWorkflowStage() {}
        }
    });

    await assert.rejects(controller.transitionCase(
        request({ permissions: ["CASE_UPDATE"], body: { targetLifecycleState: "REVIEW" } }),
        response()
    ), { status: 409, code: "WORKFLOW_REQUIRED_TASKS_INCOMPLETE" });
    assert.equal(persisted, false);

    const unavailableController = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id", workflowId: "workflow-id" }; },
            async transitionCase() { persisted = true; }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async assertLifecycleTransitionEligible() {
                throw { status: 503, code: "WORKFLOW_UNAVAILABLE" };
            },
            async advanceWorkflowStage() {}
        }
    });
    await assert.rejects(unavailableController.transitionCase(
        request({ permissions: ["CASE_UPDATE"], body: { targetLifecycleState: "REVIEW" } }),
        response()
    ), { status: 503, code: "WORKFLOW_UNAVAILABLE" });
    assert.equal(persisted, false);
});

test("workflow advancement sends conviction note and records completion idempotently", async () => {
    let workflowInput;
    let completionInput;
    const controller = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id" }; },
            async beginWorkflowAdvance(input) {
                assert.equal(input.convictionNote, "Evidence supports advancing");
                return { completed: false, operationId: "operation-id", workflowId: "workflow-id" };
            },
            async completeWorkflowAdvance(input) {
                completionInput = input;
                return { operationId: input.operationId, caseVersion: 2 };
            }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async advanceWorkflowStage(input) {
                workflowInput = input;
                return { stageId: "stage-2", stageName: "Review", workflowInstanceId: "instance-1", advancedAt: "2026-04-04T00:00:00.000Z" };
            }
        }
    });
    const res = response();

    await controller.advanceWorkflowStage(
        request({ permissions: ["CASE_UPDATE"], key: "workflow-command", body: { convictionNote: "Evidence supports advancing" } }),
        res
    );

    assert.equal(workflowInput.convictionNote, "Evidence supports advancing");
    assert.equal(workflowInput.idempotencyKey, "workflow-command");
    assert.equal(completionInput.operationId, "operation-id");
    assert.equal(res.statusCode, 200);
});

test("workflow outages do not produce success-shaped stage advancement responses", async () => {
    let completed = false;
    const controller = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id" }; },
            async beginWorkflowAdvance() { return { completed: false, operationId: "operation-id", workflowId: "workflow-id" }; },
            async completeWorkflowAdvance() { completed = true; }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async advanceWorkflowStage() { throw { status: 503, code: "WORKFLOW_UNAVAILABLE" }; }
        }
    });

    await assert.rejects(controller.advanceWorkflowStage(
        request({ permissions: ["CASE_UPDATE"], body: { convictionNote: "Evidence supports advancing" } }),
        response()
    ), { status: 503, code: "WORKFLOW_UNAVAILABLE" });
    assert.equal(completed, false);
});

test("definitive Workflow rejection closes the pending command for a safe retry", async () => {
    let failedCommand;
    const controller = createCasesController({
        casesRepository: {
            async findCase() { return { id: "case-id" }; },
            async beginWorkflowAdvance() { return { completed: false, failed: false, operationId: "operation-id", workflowId: "workflow-id" }; },
            async failWorkflowAdvance(input) { failedCommand = input; }
        },
        service: {},
        authorizeRecord: async () => true,
        getExpectedCaseVersion: () => 1,
        workflowClient: {
            async advanceWorkflowStage() {
                throw { status: 409, code: "WORKFLOW_STAGE_ADVANCE_REJECTED", message: "Required task is incomplete" };
            }
        }
    });

    await assert.rejects(controller.advanceWorkflowStage(
        request({ permissions: ["CASE_UPDATE"], key: "rejected-command", body: { convictionNote: "Reviewed evidence" } }),
        response()
    ), { status: 409, code: "WORKFLOW_STAGE_ADVANCE_REJECTED" });
    assert.equal(failedCommand.operationId, "operation-id");
    assert.deepEqual(failedCommand.failure, {
        status: 409,
        code: "WORKFLOW_STAGE_ADVANCE_REJECTED",
        message: "Required task is incomplete"
    });
});
