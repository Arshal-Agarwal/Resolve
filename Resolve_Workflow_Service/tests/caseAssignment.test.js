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
const roleClient = require("../src/security/roleClient");
const userTeamClient = require("../src/security/userTeamClient");
const { isCaseAssignee } = require("../src/security/caseAssignment");

const organizationId = "11111111-1111-4111-8111-111111111111";
const caseId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const teamId = "44444444-4444-4444-8444-444444444444";
const roleId = "55555555-5555-4555-8555-555555555555";

function context(overrides = {}) {
    return {
        resourceType: "case",
        resourceId: caseId,
        organizationId,
        ownerUserId: null,
        assignedUserIds: [],
        assignedTeamIds: [],
        assignedRoleIds: [],
        ...overrides
    };
}

test("case assignee checks recognize a directly assigned user without permission grants", async () => {
    const assigned = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context({ assignedUserIds: [userId] })
    });
    assert.equal(assigned, true);
});

test("case assignee checks recognize the case owner", async () => {
    const assigned = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context({ ownerUserId: userId })
    });
    assert.equal(assigned, true);
});

test("case assignee checks recognize current members of an assigned team", async (t) => {
    const originalGetTeams = userTeamClient.getCurrentTeamIds;
    t.after(() => {
        userTeamClient.getCurrentTeamIds = originalGetTeams;
    });
    userTeamClient.getCurrentTeamIds = async (input) => {
        assert.deepEqual(input, { userId, organizationId, accessToken: "verified-token" });
        return [teamId];
    };

    const assigned = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context({ assignedTeamIds: [teamId] })
    });
    assert.equal(assigned, true);
});

test("case assignee checks recognize members of an assigned role", async (t) => {
    const originalResolveRoles = roleClient.resolveRoleReferences;
    const originalCheckMembership = roleClient.isUserAssignedToRole;
    t.after(() => {
        roleClient.resolveRoleReferences = originalResolveRoles;
        roleClient.isUserAssignedToRole = originalCheckMembership;
    });
    roleClient.resolveRoleReferences = async (requestedOrganizationId, references) => {
        assert.equal(requestedOrganizationId, organizationId);
        assert.deepEqual(references, ["Case Team"]);
        return new Map([["case team", roleId]]);
    };
    roleClient.isUserAssignedToRole = async (input) => {
        assert.deepEqual(input, { organizationId, userId, roleId });
        return true;
    };

    const assigned = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context({ assignedRoleIds: ["Case Team"] })
    });
    assert.equal(assigned, true);
});

test("case assignee checks reject unrelated users and cross-organization cases", async () => {
    const unrelated = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context()
    });
    assert.equal(unrelated, false);

    const crossOrganization = await isCaseAssignee({
        organizationId,
        userId,
        caseId,
        accessToken: "verified-token",
        context: context({ organizationId: "66666666-6666-4666-8666-666666666666" })
    });
    assert.equal(crossOrganization, false);
});
