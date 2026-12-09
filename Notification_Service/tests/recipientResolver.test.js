const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createRecipientResolver } = require("../src/security/recipientResolver");

test("expands team and role assignments to tenant-scoped recipients", async () => {
    const tenantId = "11111111-1111-4111-8111-111111111111";
    const actorId = "22222222-2222-4222-8222-222222222222";
    const teamId = "33333333-3333-4333-8333-333333333333";
    const roleId = "44444444-4444-4444-8444-444444444444";
    const teamUserId = "55555555-5555-4555-8555-555555555555";
    const roleUserId = "66666666-6666-4666-8666-666666666666";
    const requests = [];
    const resolver = createRecipientResolver({
        USER_TEAM_SERVICE_URL: "http://user-team.local",
        RBAC_SERVICE_URL: "http://rbac.local",
        INTERNAL_SERVICE_TOKEN: "internal-token-that-is-long-enough-for-tests",
        INTERNAL_JWT_SECRET: "internal-jwt-secret-that-is-long-enough-for-tests",
        INTERNAL_JWT_ISSUER: "resolve-internal-services",
        INTERNAL_TIMEOUT_MS: 1000
    }, async (url, options) => {
        requests.push({ url, options });
        return {
            ok: true,
            async json() {
                return url.includes("member-ids")
                    ? { userIds: [teamUserId, actorId] }
                    : { userIds: [roleUserId] };
            }
        };
    });
    const teamRecipients = await resolver({
        eventType: "CaseAssigned",
        tenantId,
        actorId,
        metadata: { caseId: teamId, recipientTeamIds: [teamId] }
    });
    const roleRecipients = await resolver({
        eventType: "ApprovalRequested",
        tenantId,
        actorId,
        metadata: { approverId: null, requiredRole: roleId }
    });
    assert.deepEqual(teamRecipients, [teamUserId]);
    assert.deepEqual(roleRecipients, [roleUserId]);
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, /teams\/33333333-3333-4333-8333-333333333333\/member-ids/);
    assert.equal(requests[1].options.headers["X-Internal-Service-Token"], "internal-token-that-is-long-enough-for-tests");
});
