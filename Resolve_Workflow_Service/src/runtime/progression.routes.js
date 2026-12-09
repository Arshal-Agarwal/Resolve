const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticateCaseManagement } = require("../middleware/internalServiceAuth");
const controller = require("./progression.controller");
const validation = require("./progression.validation");

const router = express.Router();

router.post(
    "/cases/:caseId/stage-advance",
    authenticateCaseManagement,
    validation.validateCaseId,
    validation.validateStageAdvance,
    asyncHandler(controller.advanceStage)
);
router.post(
    "/cases/:caseId/lifecycle-eligibility",
    authenticateCaseManagement,
    validation.validateCaseId,
    validation.validateLifecycleEligibility,
    asyncHandler(controller.checkLifecycleEligibility)
);
router.post(
    "/cases/:caseId/workflow-instance",
    authenticateCaseManagement,
    validation.validateCaseId,
    validation.validateWorkflowInstanceProvision,
    asyncHandler(require("./runtime.controller").provisionWorkflowInstance)
);

module.exports = { router };
