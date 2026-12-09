const permissionService = require('../services/permissionService');
const userRoleService = require('../services/userRoleService');
const roleMembershipService = require('../services/roleMembershipService');
const recordAccessService = require('../services/recordAccessService');

async function check(req, res, next) {
  try {
    const allowed = await permissionService.checkPermission(req.body);
    res.status(200).json({ allowed });
  } catch (err) {
    next(err);
  }
}

async function checkBulk(req, res, next) {
  try {
    const results = await permissionService.checkPermissionsBulk(req.body);
    res.status(200).json({ results });
  } catch (err) {
    next(err);
  }
}

async function roleMembers(req, res, next) {
  try {
    const userIds = await roleMembershipService.listRoleMemberUserIds(req.body);
    res.status(200).json({ userIds });
  } catch (err) {
    next(err);
  }
}

async function checkRecord(req, res, next) {
  try {
    const allowed = await recordAccessService.checkRecordAccess({
      ...req.body,
      userId: req.auth.sub,
      organizationId: req.auth.tenantId,
    });
    res.status(200).json({ allowed });
  } catch (err) {
    next(err);
  }
}

async function checkRecordBulk(req, res, next) {
  try {
    const results = await recordAccessService.checkRecordAccessBulk({
      ...req.body,
      userId: req.auth.sub,
      organizationId: req.auth.tenantId,
    });
    res.status(200).json({ results });
  } catch (err) {
    next(err);
  }
}

async function provisionOrganizationAdmin(req, res, next) {
  try {
    const assignment = await userRoleService.ensureOrganizationAdminRole(
      req.body.organizationId,
      req.body.userId,
      req.requestId,
      req.traceId,
    );
    res.status(200).json(assignment);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  check,
  checkBulk,
  roleMembers,
  checkRecord,
  checkRecordBulk,
  provisionOrganizationAdmin,
};
