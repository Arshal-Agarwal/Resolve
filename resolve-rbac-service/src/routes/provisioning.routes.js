const { Router } = require('express');
const controller = require('../controllers/authz.controller');
const organizationProvisioningAuth = require('../middleware/organizationProvisioningAuth');
const validateBody = require('../middleware/validateBody');
const { provisionOrganizationAdminSchema } = require('../validation/schemas');

const router = Router();
router.use(organizationProvisioningAuth);
router.post(
  '/organization-admin',
  validateBody(provisionOrganizationAdminSchema),
  controller.provisionOrganizationAdmin,
);

module.exports = router;
