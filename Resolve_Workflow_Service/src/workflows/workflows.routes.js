const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticate, authorize } = require("../middleware/authenticate");
const { requireOrganizationAdmin } = require("../middleware/requireOrganizationAdmin");
const controller = require("./workflows.controller");
const validation = require("./validation");

const router = express.Router();

router.use(authenticate);
router.post("/", authorize("WORKFLOW_CREATE"), requireOrganizationAdmin, validation.validateCreateWorkflow, asyncHandler(controller.create));
router.get("/", authorize("WORKFLOW_READ"), validation.validateListQuery, asyncHandler(controller.list));
router.get("/:workflowId/versions/:version", authorize("WORKFLOW_READ"), asyncHandler(controller.getVersion));
router.get("/:workflowId/versions", authorize("WORKFLOW_READ"), asyncHandler(controller.listVersions));
router.post("/:workflowId/activate", authorize("WORKFLOW_MANAGE"), requireOrganizationAdmin, asyncHandler(controller.activate));
router.put("/:workflowId/stages/order", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateStageOrder, asyncHandler(controller.reorderStages));
router.post("/:workflowId/stages", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateCreateStage, asyncHandler(controller.addStage));
router.patch("/:workflowId/stages/:stageId", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateUpdateStage, asyncHandler(controller.updateStage));
router.delete("/:workflowId/stages/:stageId", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, asyncHandler(controller.deleteStage));
router.put("/:workflowId/stages/:stageId/nodes/order", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateNodeOrder, asyncHandler(controller.reorderNodes));
router.post("/:workflowId/stages/:stageId/nodes", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateCreateNode, asyncHandler(controller.addNode));
router.patch("/:workflowId/stages/:stageId/nodes/:nodeId", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateUpdateNode, asyncHandler(controller.updateNode));
router.delete("/:workflowId/stages/:stageId/nodes/:nodeId", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, asyncHandler(controller.deleteNode));
router.patch("/:workflowId", authorize("WORKFLOW_UPDATE"), requireOrganizationAdmin, validation.validateUpdateWorkflow, asyncHandler(controller.update));
router.delete("/:workflowId", authorize("WORKFLOW_MANAGE"), requireOrganizationAdmin, asyncHandler(controller.archive));
router.get("/:workflowId", authorize("WORKFLOW_READ"), asyncHandler(controller.get));

module.exports = { router };
