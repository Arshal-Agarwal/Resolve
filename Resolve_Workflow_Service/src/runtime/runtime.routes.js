const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticate, authorize } = require("../middleware/authenticate");
const controller = require("./runtime.controller");
const validation = require("./runtime.validation");
const approvalValidation = require("./approval.validation");

const router = express.Router();

router.use(authenticate);

router.post(
    "/cases/:caseId/workflow-instance",
    authorize("WORKFLOW_READ"),
    validation.validateCaseId,
    validation.validateCreateInstance,
    validation.validateIdempotencyKey,
    asyncHandler(controller.createWorkflowInstance)
);
router.get(
    "/cases/:caseId/workflow-instance",
    authorize("WORKFLOW_READ"),
    validation.validateCaseId,
    asyncHandler(controller.getWorkflowInstanceForCase)
);
router.get(
    "/workflow-instances/:instanceId",
    authorize("WORKFLOW_READ"),
    validation.validateInstanceId,
    asyncHandler(controller.getWorkflowInstance)
);

router.get(
    "/cases/:caseId/approvals",
    authorize("APPROVAL_READ"),
    validation.validateCaseId,
    approvalValidation.validateListApprovals,
    asyncHandler(controller.listApprovals)
);
router.get("/approvals/summary", authorize("APPROVAL_READ"), asyncHandler(controller.approvalSummary));
router.post(
    "/cases/:caseId/approvals",
    authorize("APPROVAL_REQUEST"),
    validation.validateCaseId,
    approvalValidation.validateCreateApproval,
    asyncHandler(controller.createApproval)
);
router.get(
    "/approvals/:approvalId",
    authorize("APPROVAL_READ"),
    approvalValidation.validateApprovalId,
    asyncHandler(controller.getApproval)
);
router.post(
    "/approvals/:approvalId/submissions",
    authorize("APPROVAL_REQUEST"),
    approvalValidation.validateApprovalId,
    approvalValidation.validateApprovalSubmission,
    asyncHandler(controller.submitApprovalRequest)
);
router.post(
    "/approvals/:approvalId/approve",
    authorize("APPROVAL_APPROVE"),
    approvalValidation.validateApprovalId,
    approvalValidation.validateDecision,
    approvalValidation.validateIdempotencyKey,
    asyncHandler(controller.approveApproval)
);
router.post(
    "/approvals/:approvalId/reject",
    authorize("APPROVAL_REJECT"),
    approvalValidation.validateApprovalId,
    approvalValidation.validateDecision,
    approvalValidation.validateIdempotencyKey,
    asyncHandler(controller.rejectApproval)
);
router.post(
    "/approvals/:approvalId/request-changes",
    authorize("APPROVAL_REJECT"),
    approvalValidation.validateApprovalId,
    approvalValidation.validateRequestChanges,
    approvalValidation.validateIdempotencyKey,
    asyncHandler(controller.requestApprovalChanges)
);

router.get("/tasks/search", authorize("TASK_READ"), validation.validateTaskSearchQuery, asyncHandler(controller.searchTasks));
router.get(
    "/tasks/assigned",
    authorize("TASK_READ"),
    validation.validateAssignedTaskQuery,
    asyncHandler(controller.listAssignedTasks)
);
router.get("/tasks", authorize("TASK_READ"), validation.validateListQuery, asyncHandler(controller.listTasks));
router.post("/tasks", authorize("TASK_CREATE"), validation.validateCreateTask, asyncHandler(controller.createTask));
router.get(
    "/cases/:caseId/tasks",
    authorize("TASK_READ"),
    validation.validateCaseId,
    validation.validateCaseListQuery,
    asyncHandler(controller.listTasks)
);
router.post(
    "/cases/:caseId/tasks",
    authorize("TASK_CREATE"),
    validation.validateCaseId,
    validation.validateCreateTask,
    asyncHandler(controller.createTask)
);
router.post(
    "/tasks/:taskId/complete",
    authorize("TASK_UPDATE"),
    validation.validateTaskId,
    asyncHandler(controller.completeTask)
);
router.get("/tasks/:taskId", authorize("TASK_READ"), validation.validateTaskId, asyncHandler(controller.getTask));
router.patch(
    "/tasks/:taskId",
    authorize("TASK_UPDATE"),
    validation.validateTaskId,
    validation.validateUpdateTask,
    asyncHandler(controller.updateTask)
);
router.delete("/tasks/:taskId", authorize("TASK_DELETE"), validation.validateTaskId, asyncHandler(controller.deleteTask));

module.exports = { router };
