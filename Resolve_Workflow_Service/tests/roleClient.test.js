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
const {
    resolveRoleReferences,
    isUserAssignedToRole,
    isOrganizationAdmin
} = require("../src/security/roleClient");
const env = require("../src/config/env");

const organizationId = "11111111-1111-4111-8111-111111111111";
const roleId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";

test("role references resolve through the authenticated internal RBAC API", async (t) => {
    const originalFetch = global.fetch;
    t.after(() => {
        global.fetch = originalFetch;
    });
    global.fetch = async (url, options) => {
        assert.equal(url, `${env.rbacServiceUrl}/internal/v1/assignment-targets/roles/resolve`);
        assert.match(options.headers.authorization, /^Bearer /);
        assert.deepEqual(JSON.parse(options.body), {
            organizationId,
            roleReferences: ["Approval Manager"]
        });
        return {
            ok: true,
            async json() {
                return {
                    roles: [{
                        reference: "Approval Manager",
                        id: roleId,
                        organizationId: null
                    }]
                };
            }
        };
    };
    const resolved = await resolveRoleReferences(organizationId, [" Approval Manager "]);
    assert.equal(resolved.get("approval manager"), roleId);
});

test("role membership responses are bound to the requested user and tenant", async (t) => {
    const originalFetch = global.fetch;
    t.after(() => {
        global.fetch = originalFetch;
    });
    global.fetch = async (url, options) => {
        assert.equal(url, `${env.rbacServiceUrl}/internal/v1/assignment-targets/roles/check`);
        assert.deepEqual(JSON.parse(options.body), { organizationId, userId, roleId });
        return {
            ok: true,
            async json() {
                return { organizationId, userId, roleId, assigned: true };
            }
        };
    };
    assert.equal(await isUserAssignedToRole({ organizationId, userId, roleId }), true);
});

test("organization administrator checks require the ORG_ADMIN role membership", async (t) => {
    const originalFetch = global.fetch;
    t.after(() => {
        global.fetch = originalFetch;
    });
    const requests = [];
    global.fetch = async (url, options) => {
        requests.push({ url, body: JSON.parse(options.body) });
        if (url.endsWith("/roles/resolve")) {
            return {
                ok: true,
                async json() {
                    return {
                        roles: [{ reference: "ORG_ADMIN", id: roleId, organizationId: null }]
                    };
                }
            };
        }
        return {
            ok: true,
            async json() {
                return { organizationId, userId, roleId, assigned: true };
            }
        };
    };

    assert.equal(await isOrganizationAdmin({ organizationId, userId }), true);
    assert.deepEqual(requests.map((request) => request.body), [
        { organizationId, roleReferences: ["ORG_ADMIN"] },
        { organizationId, userId, roleId }
    ]);
});
