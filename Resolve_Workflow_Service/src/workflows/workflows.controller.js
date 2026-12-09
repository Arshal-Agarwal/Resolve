const repository = require("./workflows.repository");
const { uuid } = require("./validation");
const { HttpError } = require("../errors/HttpError");

function routeId(value, resource) {
    const parsed = uuid.safeParse(value);
    if (!parsed.success) {
        throw new HttpError(404, `${resource}_NOT_FOUND`, `${resource === "WORKFLOW" ? "Workflow" : resource === "WORKFLOW_STAGE" ? "Workflow stage" : "Workflow node"} not found`);
    }
    return parsed.data;
}

function workflowParams(req) {
    return {
        tenantId: req.organizationId,
        workflowId: routeId(req.params.workflowId, "WORKFLOW"),
        actorId: req.userId
    };
}

function stageId(req) {
    return routeId(req.params.stageId, "WORKFLOW_STAGE");
}

function nodeId(req) {
    return routeId(req.params.nodeId, "WORKFLOW_NODE");
}

function createWorkflowsController(workflowsRepository = repository) {
    return {
        async create(req, res) {
            const item = await workflowsRepository.createWorkflow({
                tenantId: req.organizationId,
                actorId: req.userId,
                ...req.validatedBody
            });
            return res.status(201).json(item);
        },
        async list(req, res) {
            const result = await workflowsRepository.listWorkflows({
                tenantId: req.organizationId,
                ...req.validatedQuery
            });
            return res.status(200).json(result);
        },
        async get(req, res) {
            return res.status(200).json(
                await workflowsRepository.getWorkflow(req.organizationId, routeId(req.params.workflowId, "WORKFLOW"))
            );
        },
        async update(req, res) {
            return res.status(200).json(await workflowsRepository.updateWorkflow({
                ...workflowParams(req),
                changes: req.validatedBody
            }));
        },
        async activate(req, res) {
            return res.status(200).json(await workflowsRepository.activateWorkflow(workflowParams(req)));
        },
        async archive(req, res) {
            return res.status(200).json(await workflowsRepository.archiveWorkflow(workflowParams(req)));
        },
        async listVersions(req, res) {
            return res.status(200).json(await workflowsRepository.listVersions(
                req.organizationId,
                routeId(req.params.workflowId, "WORKFLOW")
            ));
        },
        async getVersion(req, res) {
            const version = await workflowsRepository.getVersionNumber(req.params.version);
            return res.status(200).json(await workflowsRepository.getVersion(
                req.organizationId,
                routeId(req.params.workflowId, "WORKFLOW"),
                version
            ));
        },
        async addStage(req, res) {
            return res.status(201).json(await workflowsRepository.addStage({
                ...workflowParams(req),
                stage: req.validatedBody
            }));
        },
        async updateStage(req, res) {
            return res.status(200).json(await workflowsRepository.updateStage(
                workflowParams(req), stageId(req), req.validatedBody
            ));
        },
        async deleteStage(req, res) {
            return res.status(200).json(await workflowsRepository.deleteStage(
                workflowParams(req), stageId(req)
            ));
        },
        async reorderStages(req, res) {
            return res.status(200).json(await workflowsRepository.reorderStages(
                workflowParams(req), req.validatedBody.ids
            ));
        },
        async addNode(req, res) {
            return res.status(201).json(await workflowsRepository.addNode(
                workflowParams(req), stageId(req), req.validatedBody
            ));
        },
        async updateNode(req, res) {
            return res.status(200).json(await workflowsRepository.updateNode(
                workflowParams(req), stageId(req), nodeId(req), req.validatedBody
            ));
        },
        async deleteNode(req, res) {
            return res.status(200).json(await workflowsRepository.deleteNode(
                workflowParams(req), stageId(req), nodeId(req)
            ));
        },
        async reorderNodes(req, res) {
            return res.status(200).json(await workflowsRepository.reorderNodes(
                workflowParams(req), stageId(req), req.validatedBody.ids
            ));
        }
    };
}

module.exports = createWorkflowsController();
module.exports.createWorkflowsController = createWorkflowsController;
