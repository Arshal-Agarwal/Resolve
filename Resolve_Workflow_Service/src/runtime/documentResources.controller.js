const repository = require("./documentResources.repository");
const { HttpError } = require("../errors/HttpError");
const { isOrganizationAdmin } = require("../security/roleClient");
const { isCaseAssignee } = require("../security/caseAssignment");

const resourceTypes = new Set(["case_task", "workflow_task", "workflow", "approval"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createDocumentResourcesController({
    resources = repository,
    checkOrganizationAdmin = isOrganizationAdmin,
    checkCaseAssignee = isCaseAssignee
} = {}) {
    return {
        async get(req, res) {
            const { resourceType, resourceId } = req.params;
            const tenantId = req.query.organizationId;
            const userId = req.query.userId;
            if (!resourceTypes.has(resourceType) ||
                !uuidPattern.test(resourceId) ||
                typeof tenantId !== "string" ||
                !uuidPattern.test(tenantId) ||
                (userId !== undefined &&
                    (!["workflow", "workflow_task", "approval"].includes(resourceType) ||
                        typeof userId !== "string" ||
                        !uuidPattern.test(userId)))) {
                throw new HttpError(400, "DOCUMENT_RESOURCE_INVALID", "Document resource reference is invalid");
            }
            const resource = await resources.getDocumentResource({
                tenantId,
                resourceType,
                resourceId
            });
            if (!resource) {
                throw new HttpError(404, "DOCUMENT_RESOURCE_NOT_FOUND", "Document resource not found");
            }
            const isWorkflowDefinition =
                resourceType === "workflow" ||
                (resourceType === "workflow_task" && resource.caseId === null);
            if (isWorkflowDefinition && userId) {
                const organizationAdmin = await checkOrganizationAdmin({
                    organizationId: tenantId,
                    userId
                });
                return res.status(200).json({ ...resource, organizationAdmin });
            }
            if (resourceType === "approval" && userId) {
                const accessToken = req.get("x-actor-access-token");
                if (!accessToken) {
                    throw new HttpError(401, "AUTH_MISSING_TOKEN", "Actor authentication is required");
                }
                const caseAssignee = await checkCaseAssignee({
                    organizationId: tenantId,
                    userId,
                    caseId: resource.caseId,
                    accessToken
                });
                return res.status(200).json({ ...resource, caseAssignee });
            }
            return res.status(200).json(resource);
        }
    };
}

module.exports = createDocumentResourcesController();
module.exports.createDocumentResourcesController = createDocumentResourcesController;
