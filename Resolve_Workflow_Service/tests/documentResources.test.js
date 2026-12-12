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
const { authenticateDocumentService } = require("../src/middleware/internalServiceAuth");
const { createDocumentResourcesController } = require("../src/runtime/documentResources.controller");
const { pool } = require("../src/db/pool");
const { getDocumentResource } = require("../src/runtime/documentResources.repository");

const tenantId = "22222222-2222-4222-8222-222222222222";
const resourceId = "33333333-3333-4333-8333-333333333333";
const caseId = "44444444-4444-4444-8444-444444444444";

function response() {
    return {
        statusCode: 200,
        body: null,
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

test("document service token is required for internal resource lookups", async () => {
    const req = {
        serviceName: undefined,
        get(name) {
            return name.toLowerCase() === "x-internal-service-token"
                ? process.env.INTERNAL_SERVICE_TOKEN
                : undefined;
        }
    };
    await new Promise((resolve, reject) => {
        authenticateDocumentService(req, {}, (error) => error ? reject(error) : resolve());
    });
    assert.equal(req.serviceName, "document-service");

    await assert.rejects(new Promise((resolve, reject) => {
        authenticateDocumentService({ get: () => "invalid" }, {}, (error) => error ? reject(error) : resolve());
    }), { status: 401, code: "AUTH_INVALID_SERVICE" });
});

test("document resource lookup is tenant-bound and returns only the resource ownership context", async () => {
    let lookup;
    const controller = createDocumentResourcesController({
        resources: {
            async getDocumentResource(input) {
                lookup = input;
                return {
                    resourceType: input.resourceType,
                    resourceId: input.resourceId,
                    organizationId: input.tenantId,
                    caseId
                };
            }
        }
    });
    const res = response();
    await controller.get({
        params: { resourceType: "workflow_task", resourceId },
        query: { organizationId: tenantId }
    }, res);

    assert.deepEqual(lookup, { tenantId, resourceType: "workflow_task", resourceId });
    assert.equal(res.body.caseId, caseId);

    await assert.rejects(
        controller.get({
            params: { resourceType: "unrecognized", resourceId },
            query: { organizationId: tenantId }
        }, response()),
        { status: 400, code: "DOCUMENT_RESOURCE_INVALID" }
    );
});

test("workflow attachment checks include the caller's organization administrator status", async () => {
    let membershipCheck;
    const controller = createDocumentResourcesController({
        resources: {
            async getDocumentResource(input) {
                return {
                    resourceType: input.resourceType,
                    resourceId: input.resourceId,
                    organizationId: input.tenantId,
                    caseId: null
                };
            }
        },
        async checkOrganizationAdmin(input) {
            membershipCheck = input;
            return false;
        }
    });
    const res = response();
    const userId = "55555555-5555-4555-8555-555555555555";
    await controller.get({
        params: { resourceType: "workflow", resourceId },
        query: { organizationId: tenantId, userId }
    }, res);

    assert.deepEqual(membershipCheck, { organizationId: tenantId, userId });
    assert.equal(res.body.organizationAdmin, false);
});

test("workflow template task lookups include the caller's organization administrator status", async () => {
    let membershipCheck;
    const controller = createDocumentResourcesController({
        resources: {
            async getDocumentResource(input) {
                return {
                    resourceType: input.resourceType,
                    resourceId: input.resourceId,
                    organizationId: input.tenantId,
                    caseId: null
                };
            }
        },
        async checkOrganizationAdmin(input) {
            membershipCheck = input;
            return true;
        }
    });
    const res = response();
    const userId = "55555555-5555-4555-8555-555555555555";
    await controller.get({
        params: { resourceType: "workflow_task", resourceId },
        query: { organizationId: tenantId, userId }
    }, res);

    assert.deepEqual(membershipCheck, { organizationId: tenantId, userId });
    assert.equal(res.body.resourceType, "workflow_task");
    assert.equal(res.body.organizationAdmin, true);
});

test("approval document lookups report whether the actor is assigned to the case", async () => {
    let assignmentCheck;
    const controller = createDocumentResourcesController({
        resources: {
            async getDocumentResource(input) {
                return {
                    resourceType: input.resourceType,
                    resourceId: input.resourceId,
                    organizationId: input.tenantId,
                    caseId
                };
            }
        },
        async checkCaseAssignee(input) {
            assignmentCheck = input;
            return true;
        }
    });
    const userId = "55555555-5555-4555-8555-555555555555";
    const accessToken = "verified-user-token";
    const res = response();
    await controller.get({
        params: { resourceType: "approval", resourceId },
        query: { organizationId: tenantId, userId },
        get(name) {
            return name.toLowerCase() === "x-actor-access-token" ? accessToken : undefined;
        }
    }, res);

    assert.deepEqual(assignmentCheck, {
        organizationId: tenantId,
        userId,
        caseId,
        accessToken
    });
    assert.equal(res.body.caseAssignee, true);
});

test("approval document lookups require actor authentication before checking assignment", async () => {
    const controller = createDocumentResourcesController({
        resources: {
            async getDocumentResource(input) {
                return {
                    resourceType: input.resourceType,
                    resourceId: input.resourceId,
                    organizationId: input.tenantId,
                    caseId
                };
            }
        },
        async checkCaseAssignee() {
            throw new Error("Assignment lookup must not run without actor authentication");
        }
    });

    await assert.rejects(controller.get({
        params: { resourceType: "approval", resourceId },
        query: {
            organizationId: tenantId,
            userId: "55555555-5555-4555-8555-555555555555"
        },
        get: () => undefined
    }, response()), {
        status: 401,
        code: "AUTH_MISSING_TOKEN"
    });
});

test("approval document resources are submittable only while their approval is open", async () => {
    const originalQuery = pool.query;
    pool.query = async (sql, params) => {
        assert.match(sql, /SELECT id, tenant_id, case_id, status/);
        assert.deepEqual(params, [tenantId, resourceId]);
        return {
            rowCount: 1,
            rows: [{
                id: resourceId,
                tenant_id: tenantId,
                case_id: caseId,
                status: "changes_requested"
            }]
        };
    };

    try {
        const resource = await getDocumentResource({
            tenantId,
            resourceType: "approval",
            resourceId
        });
        assert.equal(resource.approvalSubmittable, true);
    } finally {
        pool.query = originalQuery;
    }
});

test("document resource lookup resolves workflow definition nodes within their tenant", async () => {
    const originalQuery = pool.query;
    const queries = [];
    pool.query = async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("FROM runtime_tasks")) {
            return { rowCount: 0, rows: [] };
        }
        if (sql.includes("FROM workflow_nodes node")) {
            return { rowCount: 1, rows: [{ id: resourceId, tenant_id: tenantId }] };
        }
        throw new Error("Unexpected document resource query");
    };

    try {
        const resource = await getDocumentResource({
            tenantId,
            resourceType: "workflow_task",
            resourceId
        });
        assert.deepEqual(resource, {
            resourceType: "workflow_task",
            resourceId,
            organizationId: tenantId,
            caseId: null
        });
        assert.equal(queries.length, 2);
        assert.deepEqual(queries[1].params, [tenantId, resourceId]);
        assert.match(queries[1].sql, /workflow\.tenant_id = \$1/);
    } finally {
        pool.query = originalQuery;
    }
});
