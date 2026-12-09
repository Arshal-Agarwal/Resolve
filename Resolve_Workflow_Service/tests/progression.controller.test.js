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
