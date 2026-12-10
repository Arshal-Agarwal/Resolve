const repository = require("./documentResources.repository");
const { HttpError } = require("../errors/HttpError");
const { isOrganizationAdmin } = require("../security/roleClient");

const resourceTypes = new Set(["case_task", "workflow_task", "workflow", "approval"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createDocumentResourcesController({
    resources = repository,
    checkOrganizationAdmin = isOrganizationAdmin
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
                    (!["workflow", "workflow_task"].includes(resourceType) ||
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
            return res.status(200).json(resource);
        }
    };
}

module.exports = createDocumentResourcesController();
module.exports.createDocumentResourcesController = createDocumentResourcesController;
