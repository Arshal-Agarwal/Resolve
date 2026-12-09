const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticate, authorize } = require("../middleware/authenticate");
const { internalAuth } = require("../middleware/internalAuth");
const { authenticateAccessToken } = require("../security/accessToken");
const controller = require("./cases.controller");
const {
    validateCreateCase,
    validateUpdateCase,
    validateListQuery,
    validateHistoryQuery,
    validateCaseIdParam,
    validateAssignment,
    validateTransition,
    validateBlock,
    validateComment,
    validateCommentsQuery,
    validateWorkflowStageAdvance
} = require("./cases.validation");

const router = express.Router();

router.post("/", authenticate, authorize("CASE_CREATE"), validateCreateCase, asyncHandler(controller.createCase));
router.get("/summary", authenticate, authorize("CASE_READ"), asyncHandler(controller.getDashboardSummary));
router.get("/", authenticate, authorize("CASE_READ"), validateListQuery, asyncHandler(controller.listCases));
router.get("/:caseId/history", authenticate, authorize("CASE_READ"), validateCaseIdParam, validateHistoryQuery, asyncHandler(controller.listCaseHistory));
router.get("/:caseId/status-history", authenticate, validateCaseIdParam, validateHistoryQuery, asyncHandler(controller.listStatusHistory));
router.get("/:caseId/assignment-history", authenticate, validateCaseIdParam, validateHistoryQuery, asyncHandler(controller.listAssignmentHistory));
router.get("/:caseId/workflow-instance/provisioning", authenticate, validateCaseIdParam, asyncHandler(controller.getWorkflowInstanceProvisioning));
router.get("/:caseId/comments", authenticate, validateCaseIdParam, validateCommentsQuery, asyncHandler(controller.listComments));
router.post("/:caseId/comments", authenticate, validateCaseIdParam, validateComment, asyncHandler(controller.addComment));
router.put("/:caseId/assignments", authenticate, validateCaseIdParam, validateAssignment, asyncHandler(controller.updateAssignments));
router.post("/:caseId/transitions", authenticate, validateCaseIdParam, validateTransition, asyncHandler(controller.transitionCase));
router.post("/:caseId/block", authenticate, validateCaseIdParam, validateBlock, asyncHandler(controller.blockCase));
router.delete("/:caseId/block", authenticate, validateCaseIdParam, asyncHandler(controller.unblockCase));
router.post("/:caseId/workflow-instance/stage-advance", authenticate, validateCaseIdParam, validateWorkflowStageAdvance, asyncHandler(controller.advanceWorkflowStage));
router.get("/:caseId", authenticate, authorize("CASE_READ"), validateCaseIdParam, asyncHandler(controller.getCase));
router.patch("/:caseId", authenticate, authorize("CASE_UPDATE"), validateCaseIdParam, validateUpdateCase, asyncHandler(controller.updateCase));
router.delete("/:caseId", authenticate, authorize("CASE_ARCHIVE"), validateCaseIdParam, asyncHandler(controller.archiveCase));

const internalRouter = express.Router();
internalRouter.get(
    "/cases/:caseId/read-access",
    authenticateAccessToken,
    internalAuth,
    validateCaseIdParam,
    asyncHandler(controller.checkCaseReadAccess)
);
internalRouter.get(
    "/cases/:caseId/authorization-context",
    authenticateAccessToken,
    internalAuth,
    validateCaseIdParam,
    asyncHandler(controller.getAuthorizationContext)
);

module.exports = { router, internalRouter };
