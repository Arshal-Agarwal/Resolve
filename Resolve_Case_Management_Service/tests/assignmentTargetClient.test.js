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
const { resolveAssignmentTargets } = require("../src/security/assignmentTargetClient");

const organizationId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const teamId = "33333333-3333-4333-8333-333333333333";
const roleId = "44444444-4444-4444-8444-444444444444";

test("assignment references are validated and role names canonicalize to tenant role IDs", async () => {
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (url, options) => {
        requests.push({ url, options, body: JSON.parse(options.body) });
        const payload = url.includes("/internal/v1/assignment-targets/resolve")
            ? {
                users: [{ id: userId, organizationId, status: "ACTIVE" }],
                teams: [{ id: teamId, organizationId, status: "ACTIVE" }]
            }
            : { roles: [{ reference: "CASE_MANAGER", id: roleId }] };
        return { ok: true, status: 200, json: async () => payload };
    };

    try {
        const result = await resolveAssignmentTargets(organizationId, {
            ownerUserId: userId,
            assignedUserIds: [userId],
            assignedTeamIds: [teamId],
            assignedRoleIds: ["CASE_MANAGER"]
        });
        assert.deepEqual(result.assignedRoleIds, [roleId]);
        assert.equal(requests.length, 2);
        assert.ok(requests.every(({ options }) => /^Bearer \S+$/.test(options.headers.authorization)));
    } finally {
        global.fetch = originalFetch;
    }
});

test("cross-tenant assignment references fail closed", async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
            users: [{ id: userId, organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "ACTIVE" }],
            teams: []
        })
    });

    try {
        await assert.rejects(
            resolveAssignmentTargets(organizationId, { assignedUserIds: [userId] }),
            { status: 400, code: "CASE_ASSIGNMENT_TARGET_INVALID" }
        );
    } finally {
        global.fetch = originalFetch;
    }
});
