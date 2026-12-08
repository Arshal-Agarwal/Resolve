const permissionClient = require("./permissionClient");
const caseClient = require("./caseClient");
const userTeamClient = require("./userTeamClient");

function createDocumentAuthorizationService({
    checkPermission,
    getCaseAuthorizationContext,
    getCurrentTeamIds,
    checkRecordAccess
}) {
    return {
        async authorizeCase(req, permission) {
            const { userId, tenantId } = req.user;
            const accessToken = req.accessToken;
            const hasPermission = await checkPermission({ userId, tenantId, permission, accessToken });
            if (!hasPermission) {
                return {
                    allowed: false,
                    status: 403,
                    code: "DOCUMENT_FORBIDDEN",
                    message: "Caller lacks permission for this document operation"
                };
            }

            const caseContext = await getCaseAuthorizationContext({
                caseId: req.params.caseId,
                accessToken
            });
            if (!caseContext || caseContext.organizationId !== tenantId) {
                return {
                    allowed: false,
                    status: 404,
                    code: "CASE_NOT_FOUND",
                    message: "Case not found"
                };
            }

            const teamIds = await getCurrentTeamIds({ userId, tenantId, accessToken });
            const recordChain = [{
                resourceType: caseContext.resourceType,
                resourceId: caseContext.resourceId,
                organizationId: caseContext.organizationId,
                creatorUserId: caseContext.creatorUserId,
                ...(caseContext.ownerUserId ? { ownerUserId: caseContext.ownerUserId } : {}),
                assignedUserIds: caseContext.assignedUserIds,
                assignedTeamIds: caseContext.assignedTeamIds,
                assignedRoleIds: caseContext.assignedRoleIds,
                relatedUserIds: caseContext.relatedUserIds,
                relatedRoleIds: caseContext.relatedRoleIds
            }];
            const visible = await checkRecordAccess({
                permission,
                teamIds,
                recordChain,
                accessToken
            });
            if (!visible) {
                return {
                    allowed: false,
                    status: 404,
                    code: "CASE_NOT_FOUND",
                    message: "Case not found"
                };
            }
            return { allowed: true };
        }
    };
}

module.exports = createDocumentAuthorizationService({
    checkPermission: permissionClient.checkPermission,
    getCaseAuthorizationContext: caseClient.getCaseAuthorizationContext,
    getCurrentTeamIds: userTeamClient.getCurrentTeamIds,
    checkRecordAccess: permissionClient.checkRecordAccess
});
module.exports.createDocumentAuthorizationService = createDocumentAuthorizationService;
