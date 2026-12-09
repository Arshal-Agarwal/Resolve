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

module.exports = { router };
