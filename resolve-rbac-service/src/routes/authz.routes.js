const { Router } = require('express');
const controller = require('../controllers/authz.controller');
const { authenticate } = require('../middleware/authenticate');
const internalAuth = require('../middleware/internalAuth');
const validateBody = require('../middleware/validateBody');
const {
  authzCheckSchema,
  authzCheckBulkSchema,
  roleMembersSchema,
  recordCheckSchema,
  recordCheckBulkSchema,
} = require('../validation/schemas');

const router = Router();

router.use(internalAuth);

router.post('/check', validateBody(authzCheckSchema), controller.check);
router.post('/check-bulk', validateBody(authzCheckBulkSchema), controller.checkBulk);
router.post('/role-members', validateBody(roleMembersSchema), controller.roleMembers);
router.post(
  '/record-check',
  authenticate,
  validateBody(recordCheckSchema),
  controller.checkRecord,
);
router.post(
  '/record-check-bulk',
  authenticate,
  validateBody(recordCheckBulkSchema),
  controller.checkRecordBulk,
);

module.exports = router;
