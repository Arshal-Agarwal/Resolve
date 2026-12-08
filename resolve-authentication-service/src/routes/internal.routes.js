const { Router } = require('express');
const { authenticateOrganizationService } = require('../middleware/internalServiceAuth');
const validateBody = require('../middleware/validateBody');
const invitationService = require('../services/invitationService');
const { z } = require('zod');

const router = Router();
const invitationSchema = z.object({
  userId: z.string().uuid(),
  organizationId: z.string().uuid(),
}).strict();

router.use(authenticateOrganizationService);
router.post('/invitations', validateBody(invitationSchema), async (req, res, next) => {
  try {
    const result = await invitationService.createInvitation(req.body);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
