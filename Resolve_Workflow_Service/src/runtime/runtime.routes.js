const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticate, authorize } = require("../middleware/authenticate");
const controller = require("./runtime.controller");
const validation = require("./runtime.validation");

const router = express.Router();

router.use(authenticate);

router.post(
    "/cases/:caseId/workflow-instance",
    authorize("WORKFLOW_READ"),
    validation.validateCaseId,
    validation.validateCreateInstance,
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
