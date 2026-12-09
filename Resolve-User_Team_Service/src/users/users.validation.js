const { z } = require('zod');
const { HttpError } = require('../middleware/errorHandler');

const STATUSES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
const uuid = z.string().uuid();
const email = z.string().trim().email().transform((value) => value.toLowerCase());
const username = z.string().trim().min(1).max(100);
const createSchema = z.object({
  email,
  username: username.optional(),
  fullName: z.string().trim().min(1).max(255),
  status: z.enum([...STATUSES, 'active', 'disabled']).optional(),
  teamId: uuid.nullable().optional(),
}).strict();
const assignRoleSchema = z.object({
  roleId: uuid,
  isPrimary: z.boolean().optional(),
}).strict();
const listQuerySchema = z.object({
  email: email.optional(),
  username: username.optional(),
  q: z.string().trim().min(2).max(120).optional(),
  status: z.enum([...STATUSES, 'active', 'disabled']).optional(),
  teamId: uuid.optional(),
}).passthrough();
const patchSchema = z.object({
  email: email.optional(),
  username: username.optional(),
  fullName: z.string().trim().min(1).max(255).optional(),
  status: z.string().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field must be provided');

function fieldErrors(err) {
  return err.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    code: issue.code === 'invalid_string' && issue.validation === 'email' ? 'INVALID_FORMAT' : 'INVALID_VALUE',
    message: issue.message,
  }));
}
function validateCreateUser(req, res, next) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return next(new HttpError(400, 'USER_VALIDATION_ERROR', 'Request validation failed', fieldErrors(parsed.error)));
  req.validatedBody = parsed.data;
  return next();
}
function validatePatchUser(req, res, next) {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return next(new HttpError(400, 'USER_VALIDATION_ERROR', 'Request validation failed', fieldErrors(parsed.error)));
  if (
    parsed.data.status !== undefined &&
    ![...STATUSES, 'active', 'disabled'].includes(parsed.data.status)
  ) {
    return next(new HttpError(400, 'USER_INVALID_STATUS', 'Request validation failed', [
      { field: 'status', code: 'INVALID_ENUM_VALUE', message: 'status must be ACTIVE, INACTIVE, SUSPENDED, active, or disabled' },
    ]));
  }
  req.validatedBody = parsed.data;
  return next();
}
function validateUserIdParam(req, res, next) {
  if (!uuid.safeParse(req.params.id).success) return next(new HttpError(404, 'USER_NOT_FOUND', 'User not found'));
  return next();
}
function validateRoleIdParam(req, res, next) {
  if (!uuid.safeParse(req.params.roleId).success) {
    return next(new HttpError(404, 'ROLE_NOT_FOUND', 'Role assignment not found'));
  }
  return next();
}
function validateAssignRole(req, res, next) {
  const parsed = assignRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'USER_VALIDATION_ERROR', 'Request validation failed', fieldErrors(parsed.error)));
  }
  req.validatedBody = parsed.data;
  return next();
}
function validateUserListQuery(req, res, next) {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return next(new HttpError(400, 'USER_VALIDATION_ERROR', 'Request validation failed', fieldErrors(parsed.error)));
  }
  req.validatedQuery = parsed.data;
  return next();
}
module.exports = {
  STATUSES,
  validateCreateUser,
  validatePatchUser,
  validateUserIdParam,
  validateRoleIdParam,
  validateAssignRole,
  validateUserListQuery,
};