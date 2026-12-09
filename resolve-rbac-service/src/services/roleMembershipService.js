const roleService = require('./roleService');
const userRoleService = require('./userRoleService');
const { getPool } = require('../db/pool');

async function isUserAssignedToRole({ organizationId, userId, roleId }) {
  const [role] = await roleService.resolveAssignmentRoleReferences({
    organizationId,
    roleReferences: [roleId],
  });
  if (!role || !role.id) return false;
  const assignments = await userRoleService.listUserRoles(organizationId, userId);
  return assignments.some((assignment) => assignment.id.toLowerCase() === role.id.toLowerCase());
}

async function listRoleMemberUserIds({ organizationId, roleId }) {
  const { rows } = await getPool().query(
    `SELECT DISTINCT ur.user_id
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.organization_id = $1 AND ur.role_id = $2
        AND (r.organization_id IS NULL OR r.organization_id = $1)
      ORDER BY ur.user_id`,
    [organizationId, roleId],
  );
  return rows.map((row) => row.user_id);
}

module.exports = { isUserAssignedToRole, listRoleMemberUserIds };
