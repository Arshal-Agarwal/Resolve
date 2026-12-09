const { Router } = require('express');
const { z } = require('zod');
const { fromCode } = require('../errors/AppError');
const roleService = require('../services/roleService');
const roleMembershipService = require('../services/roleMembershipService');
const caseAssignmentAuth = require('../middleware/caseAssignmentAuth');

const router = Router();
const resolveSchema = z.object({
  organizationId: z.string().uuid(),
  roleReferences: z.array(z.string().trim().min(1).max(100)).max(100),
}).strict();
const checkSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
  roleId: z.string().uuid(),
}).strict();

router.use(caseAssignmentAuth);
router.post('/roles/resolve', async (req, res, next) => {
  const parsed = resolveSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return next(fromCode('AUTHZ_VALIDATION_ERROR', 'Request body failed validation.', parsed.error.flatten()));
  }
  try {
    const roles = await roleService.resolveAssignmentRoleReferences(parsed.data);
    return res.status(200).json({ roles });
  } catch (error) {
    return next(error);
  }
});

router.post('/roles/check', async (req, res, next) => {
  const parsed = checkSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return next(fromCode('AUTHZ_VALIDATION_ERROR', 'Request body failed validation.', parsed.error.flatten()));
  }
  try {
    const assigned = await roleMembershipService.isUserAssignedToRole({
      organizationId: parsed.data.organizationId,
      userId: parsed.data.userId,
      roleId: parsed.data.roleId,
    });
    return res.status(200).json({
      organizationId: parsed.data.organizationId,
      userId: parsed.data.userId,
      roleId: parsed.data.roleId,
      assigned,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
