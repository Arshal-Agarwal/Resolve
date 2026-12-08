const { Router } = require('express');
const { z } = require('zod');
const { fromCode } = require('../errors/AppError');
const roleService = require('../services/roleService');
const caseAssignmentAuth = require('../middleware/caseAssignmentAuth');

const router = Router();
const schema = z.object({
  organizationId: z.string().uuid(),
  roleReferences: z.array(z.string().trim().min(1).max(100)).max(100),
}).strict();

router.use(caseAssignmentAuth);
router.post('/roles/resolve', async (req, res, next) => {
  const parsed = schema.safeParse(req.body ?? {});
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

module.exports = router;
