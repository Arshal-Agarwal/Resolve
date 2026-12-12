const permissionClient = require("./permissionClient");
const caseClient = require("./caseClient");
const userTeamClient = require("./userTeamClient");
const workflowClient = require("./workflowClient");

const parentPermissions = {
    case_task: "TASK_READ",
    workflow_task: "TASK_READ",
    workflow: "WORKFLOW_READ",
    approval: "APPROVAL_READ"
};

function denied(status, code, message) {
    return { allowed: false, status, code, message };
}

function createDocumentAuthorizationService({
    checkPermission,
    getCaseAuthorizationContext,
    getCurrentTeamIds,
    checkRecordAccess,
    getDocumentResource
}) {
    async function authorizeCaseVisibility(req, permission, caseId) {
        const { userId, tenantId } = req.user;
        const accessToken = req.accessToken;
        const caseContext = await getCaseAuthorizationContext({ caseId, accessToken });
        if (!caseContext || caseContext.organizationId.toLowerCase() !== tenantId.toLowerCase() ||
            caseContext.resourceId.toLowerCase() !== caseId.toLowerCase()) {
            return denied(404, "CASE_NOT_FOUND", "Case not found");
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
        const visible = await checkRecordAccess({ permission, teamIds, recordChain, accessToken });
        return visible
            ? { allowed: true }
            : denied(404, "CASE_NOT_FOUND", "Case not found");
    }

    async function evaluateResource(req, permission, resourceType, resourceId) {
        const { tenantId } = req.user;
        if (resourceType === "case") {
            return authorizeCaseVisibility(req, permission, resourceId);
        }

        const requiredParentPermission = parentPermissions[resourceType];
        if (!requiredParentPermission) {
            return denied(404, "DOCUMENT_RESOURCE_NOT_FOUND", "Document resource not found");
        }

        const workflowAttachmentMutation =
            (resourceType === "workflow" || resourceType === "workflow_task") &&
            (permission === "DOCUMENT_UPLOAD" || permission === "DOCUMENT_DELETE");
        const approvalAttachmentMutation =
            resourceType === "approval" && permission === "DOCUMENT_UPLOAD";
        const resource = await getDocumentResource({
            resourceType,
            resourceId,
            tenantId,
            ...(workflowAttachmentMutation || approvalAttachmentMutation
                ? { userId: req.user.userId }
                : {}),
            ...(approvalAttachmentMutation ? { accessToken: req.accessToken } : {})
        });
        if (!resource || resource.organizationId.toLowerCase() !== tenantId.toLowerCase() ||
            resource.resourceId.toLowerCase() !== resourceId.toLowerCase()) {
            return denied(404, "DOCUMENT_RESOURCE_NOT_FOUND", "Document resource not found");
        }

        const workflowTemplateTask =
            resourceType === "workflow_task" && resource.caseId === null;
        const isWorkflowDefinition = resourceType === "workflow" || workflowTemplateTask;
        const parentPermission = workflowTemplateTask ? "WORKFLOW_READ" : requiredParentPermission;
        const parentAllowed = approvalAttachmentMutation || await checkPermission({
            userId: req.user.userId,
            tenantId,
            permission: parentPermission,
            accessToken: req.accessToken
        });
        if (!parentAllowed) {
            return denied(404, "DOCUMENT_RESOURCE_NOT_FOUND", "Document resource not found");
        }

        if (workflowAttachmentMutation && isWorkflowDefinition && resource.organizationAdmin !== true) {
            return denied(
                403,
                "ORG_ADMIN_REQUIRED",
                "Only organization administrators may modify workflow attachments"
            );
        }
        if (approvalAttachmentMutation) {
            if (!resource.caseAssignee) {
                return denied(
                    403,
                    "APPROVAL_CASE_ASSIGNMENT_REQUIRED",
                    "Only users assigned to this case may attach approval documents"
                );
            }
            return resource.approvalSubmittable
                ? { allowed: true }
                : denied(
                    409,
                    "APPROVAL_NOT_PENDING",
                    "Documents can only be attached to an open approval"
                );
        }
        if ((permission === "DOCUMENT_READ" || permission === "DOCUMENT_DOWNLOAD") &&
            resource.assigneeUserId && resource.assigneeUserId.toLowerCase() === req.user.userId.toLowerCase()) {
            return { allowed: true };
        }
        if (resource.caseId) {
            return authorizeCaseVisibility(req, permission, resource.caseId);
        }
        return { allowed: true };
    }

    async function authorizeDocumentPermission(req, permission) {
        const { userId, tenantId } = req.user;
        const allowed = await checkPermission({
            userId,
            tenantId,
            permission,
            accessToken: req.accessToken
        });
        return allowed
            ? { allowed: true }
            : denied(403, "DOCUMENT_FORBIDDEN", "Caller lacks permission for this document operation");
    }

    async function authorizeResource(req, permission, resourceType, resourceId) {
        const approvalAttachmentMutation =
            resourceType === "approval" && permission === "DOCUMENT_UPLOAD";
        const documentPermission = approvalAttachmentMutation
            ? { allowed: true }
            : await authorizeDocumentPermission(req, permission);
        if (!documentPermission.allowed) return documentPermission;
        return evaluateResource(req, permission, resourceType, resourceId);
    }

    async function authorizeDocument(req, permission, associations, requiredAssociation = null, permissionChecked = false) {
        if (!permissionChecked) {
            const documentPermission = await authorizeDocumentPermission(req, permission);
            if (!documentPermission.allowed) return documentPermission;
        }

        const candidates = associations.filter((association) =>
            association.resource_type !== "document" &&
            (!requiredAssociation ||
                (association.resource_type === requiredAssociation.resourceType &&
                    association.resource_id.toLowerCase() === requiredAssociation.resourceId.toLowerCase()))
        );
        const visibleAssociations = [];
        for (const association of candidates) {
            const decision = await evaluateResource(
                req,
                permission,
                association.resource_type,
                association.resource_id
            );
            if (decision.allowed) visibleAssociations.push(association);
        }
        if (!visibleAssociations.length) {
            const caseOnly = requiredAssociation && requiredAssociation.resourceType === "case";
            return denied(
                404,
                caseOnly ? "CASE_NOT_FOUND" : "DOCUMENT_NOT_FOUND",
                caseOnly ? "Case not found" : "Document not found"
            );
        }
        return { allowed: true, associations: visibleAssociations };
    }

    return {
        authorizeCase(req, permission) {
            return authorizeResource(req, permission, "case", req.params.caseId);
        },
        authorizeResource,
        authorizeDocument,
        authorizeDocumentPermission
    };
}

module.exports = createDocumentAuthorizationService({
    checkPermission: permissionClient.checkPermission,
    getCaseAuthorizationContext: caseClient.getCaseAuthorizationContext,
    getCurrentTeamIds: userTeamClient.getCurrentTeamIds,
    checkRecordAccess: permissionClient.checkRecordAccess,
    getDocumentResource: workflowClient.getDocumentResource
});
module.exports.createDocumentAuthorizationService = createDocumentAuthorizationService;
