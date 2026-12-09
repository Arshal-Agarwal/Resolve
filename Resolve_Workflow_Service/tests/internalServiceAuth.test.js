process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://workflow:workflow@localhost:5432/workflow";
process.env.JWT_JWKS_URL = process.env.JWT_JWKS_URL || "http://localhost:4001/.well-known/jwks.json";
process.env.JWT_ISSUER = process.env.JWT_ISSUER || "resolve-authentication-service";
process.env.REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || "http://localhost:4300";
process.env.USER_TEAM_SERVICE_URL = process.env.USER_TEAM_SERVICE_URL || "http://localhost:8080";
process.env.CASE_MANAGEMENT_SERVICE_URL = process.env.CASE_MANAGEMENT_SERVICE_URL || "http://localhost:3002";
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || "test-internal-service-token-at-least-32";
process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || "test-internal-jwt-secret-at-least-32-chars";
process.env.INTERNAL_JWT_ISSUER = process.env.INTERNAL_JWT_ISSUER || "resolve-internal-services";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SignJWT } = require("jose");
const env = require("../src/config/env");
const { authenticateCaseManagement } = require("../src/middleware/internalServiceAuth");

async function token(service) {
    return new SignJWT({ service, type: "service" })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer(env.internalJwtIssuer)
        .setIssuedAt()
        .setExpirationTime("60s")
        .sign(new TextEncoder().encode(env.internalJwtSecret));
}

function authenticate(value) {
    const req = {
        serviceName: undefined,
        get(name) {
            return name.toLowerCase() === "authorization" ? `Bearer ${value}` : undefined;
        }
    };
    return new Promise((resolve, reject) => {
        authenticateCaseManagement(req, {}, (error) => error ? reject(error) : resolve(req));
    });
}

test("only Case Management service tokens can call the internal progression API", async () => {
    const accepted = await authenticate(await token("case-management-service"));
    assert.equal(accepted.serviceName, "case-management-service");

    await assert.rejects(
        authenticate(await token("workflow-service")),
        { status: 403, code: "AUTH_FORBIDDEN_SERVICE" }
    );
    await assert.rejects(authenticate("not-a-jwt"), { status: 401, code: "AUTH_INVALID_TOKEN" });
});
