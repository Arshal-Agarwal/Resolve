const caseClient = require("./caseClient");
const roleClient = require("./roleClient");
const userTeamClient = require("./userTeamClient");

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function isCaseAssignee({ organizationId, userId, caseId, accessToken, context }) {
    const caseContext = context || await caseClient.getCaseAuthorizationContext({ caseId, accessToken });
    if (!caseContext ||
        caseContext.resourceType !== "case" ||
        caseContext.organizationId.toLowerCase() !== organizationId.toLowerCase() ||
        caseContext.resourceId.toLowerCase() !== caseId.toLowerCase()) {
        return false;
    }

    if (caseContext.ownerUserId?.toLowerCase() === userId.toLowerCase()) {
        return true;
    }

    if (caseContext.assignedUserIds.some((assignedUserId) =>
        assignedUserId.toLowerCase() === userId.toLowerCase())) {
        return true;
    }

    if (caseContext.assignedTeamIds.length) {
        const teamIds = await userTeamClient.getCurrentTeamIds({ userId, organizationId, accessToken });
        if (caseContext.assignedTeamIds.some((assignedTeamId) =>
            teamIds.some((teamId) => teamId.toLowerCase() === assignedTeamId.toLowerCase()))) {
            return true;
        }
    }

    const assignedRoleIds = caseContext.assignedRoleIds;
    if (!assignedRoleIds.length) return false;

    const roleIds = assignedRoleIds.filter((roleId) => uuidPattern.test(roleId));
    const roleReferences = assignedRoleIds.filter((roleId) => !uuidPattern.test(roleId));
    if (roleReferences.length) {
        const resolvedRoles = await roleClient.resolveRoleReferences(organizationId, roleReferences);
        roleIds.push(...resolvedRoles.values());
    }

    for (const roleId of new Set(roleIds)) {
        if (await roleClient.isUserAssignedToRole({ organizationId, userId, roleId })) return true;
    }
    return false;
}

module.exports = { isCaseAssignee };
