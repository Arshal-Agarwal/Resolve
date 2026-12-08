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
const app = require("../src/app");

test("health and API errors use the service JSON response format", async (t) => {
    const server = app.listen(0);
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    }));
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${baseUrl}/health/live`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).service, "case-management-service");

    const missing = await fetch(`${baseUrl}/api/v1/missing`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.json();
    assert.equal(missingBody.code, "ROUTE_NOT_FOUND");
    assert.ok(missingBody.requestId);

    const invalidJson = await fetch(`${baseUrl}/api/v1/cases`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{"
    });
    assert.equal(invalidJson.status, 400);
    assert.equal((await invalidJson.json()).code, "INVALID_JSON");
});
