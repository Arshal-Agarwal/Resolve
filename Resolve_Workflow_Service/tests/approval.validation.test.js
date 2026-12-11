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
const validation = require("../src/runtime/approval.validation");

const uuid = "11111111-1111-4111-8111-111111111111";

function run(middleware, req) {
    req.get = (name) => req.headers && req.headers[name.toLowerCase()];
    return new Promise((resolve, reject) => {
        middleware(req, {}, (error) => {
            if (error) {
                reject(error);
            } else {
                resolve(req);
            }
        });
    });
}

test("approval request validation requires a case stage, assignee, and reason", async () => {
    const req = await run(validation.validateCreateApproval, {
        body: {
            workflowInstanceId: uuid,
            stageId: uuid,
            approver: { type: "role", id: "workflow-manager" },
            reason: "Manager review"
        }
    });
    assert.equal(req.validatedBody.reason, "Manager review");
    await assert.rejects(run(validation.validateCreateApproval, {
        body: {
            workflowInstanceId: uuid,
            stageId: uuid,
            approver: { type: "team", id: uuid },
            reason: ""
        }
    }), { code: "APPROVAL_VALIDATION_ERROR" });
});

test("approval decisions require an idempotency key", async () => {
    const req = await run(validation.validateDecision, { body: { decisionNote: "Reviewed" } });
    assert.equal(req.validatedBody.decisionNote, "Reviewed");
    await assert.rejects(run(validation.validateIdempotencyKey, { headers: {} }), {
        code: "IDEMPOTENCY_KEY_REQUIRED"
    });
    const withKey = await run(validation.validateIdempotencyKey, {
        headers: { "idempotency-key": "approval-decision-1" }
    });
    assert.equal(withKey.idempotencyKey, "approval-decision-1");
});

test("approval request submissions require non-empty request text", async () => {
    const req = await run(validation.validateApprovalSubmission, {
        body: { requestText: "  Please review the attached evidence.  " }
    });
    assert.equal(req.validatedBody.requestText, "Please review the attached evidence.");
    await assert.rejects(run(validation.validateApprovalSubmission, {
        body: { requestText: "   " }
    }), { code: "APPROVAL_VALIDATION_ERROR" });
});

test("requesting approval changes requires non-empty feedback", async () => {
    const req = await run(validation.validateRequestChanges, {
        body: { decisionNote: "  Please attach the updated report.  " }
    });
    assert.equal(req.validatedBody.decisionNote, "Please attach the updated report.");
    await assert.rejects(run(validation.validateRequestChanges, {
        body: { decisionNote: "   " }
    }), { code: "APPROVAL_VALIDATION_ERROR" });
});
