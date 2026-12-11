const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');
const { idempotencyMiddleware } = require('../middleware/idempotency');
const { authenticate } = require('../middleware/authenticate');
const { authorize } = require('../middleware/authorize');
const controller = require('./users.controller');
const {
  validateCreateUser,
  validatePatchUser,
  validateUserIdParam,
  validateRoleIdParam,
  validateAssignRole,
  validateUserListQuery,
} = require('./users.validation');
const router = express.Router();
router.post('/', authenticate, authorize('USER_CREATE'), validateCreateUser, idempotencyMiddleware, asyncHandler(controller.createUser));
router.get('/', authenticate, authorize('USER_READ'), validateUserListQuery, asyncHandler(controller.listUsers));
router.get('/approval-approvers', authenticate, authorize('APPROVAL_REQUEST'), asyncHandler(controller.listApprovalApprovers));
router.get('/:id/roles', authenticate, validateUserIdParam, asyncHandler(controller.getUserRoles));
router.post('/:id/roles', authenticate, authorize('ROLE_MANAGE'), validateUserIdParam, validateAssignRole, asyncHandler(controller.assignUserRole));
router.delete('/:id/roles/:roleId', authenticate, authorize('ROLE_MANAGE'), validateUserIdParam, validateRoleIdParam, asyncHandler(controller.revokeUserRole));
router.post('/:id/invitations', authenticate, authorize('USER_CREATE'), validateUserIdParam, asyncHandler(controller.inviteUser));
router.get('/:id', authenticate, validateUserIdParam, asyncHandler(controller.getUserById));
router.patch('/:id', authenticate, validateUserIdParam, validatePatchUser, asyncHandler(controller.patchUser));
// User deactivation is a status PATCH; hard-delete route intentionally omitted.
module.exports = router;