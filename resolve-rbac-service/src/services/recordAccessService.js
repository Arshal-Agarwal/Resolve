const { getPool } = require('../db/pool');
const { fromCode } = require('../errors/AppError');
const { permissionCodeExists } = require('./permissionService');

function intersects(values, candidates) {
  const candidateSet = new Set(candidates);
  return values.some((value) => candidateSet.has(value));
}

function scopeMatches(scope, record, actor, grant) {
  switch (scope) {
    case 'platform':
      return (
        grant.name === 'PLATFORM_ADMIN' &&
        grant.is_system_role &&
        grant.data_scopes.includes('platform')
      );
    case 'organization':
      return record.organizationId === actor.organizationId;
    case 'team':
      return intersects(record.assignedTeamIds || [], actor.teamIds);
    case 'assigned':
      return (
        (record.assignedUserIds || []).includes(actor.userId) ||
        intersects(record.assignedTeamIds || [], actor.teamIds) ||
        intersects(record.assignedRoleIds || [], actor.roleIds)
      );
    case 'related':
      return (
        record.creatorUserId === actor.userId ||
        record.ownerUserId === actor.userId ||
        (record.relatedUserIds || []).includes(actor.userId) ||
        intersects(record.relatedRoleIds || [], actor.roleIds)
      );
    case 'self':
      return (
        record.selfUserId === actor.userId ||
        (record.resourceType === 'user' && record.resourceId === actor.userId)
      );
    default:
      return false;
  }
}

function roleGrantCoversCheck(grant, check, actor) {
  const targetOrganizationId = check.recordChain[0].organizationId;
  const isPlatformGrant =
    grant.name === 'PLATFORM_ADMIN' &&
    grant.is_system_role &&
    grant.data_scopes.includes('platform');
  const tenantGrant = grant.assignment_organization_id === actor.organizationId;

  if (targetOrganizationId !== actor.organizationId && !isPlatformGrant) return false;
  if (!tenantGrant && !isPlatformGrant) return false;

  return check.recordChain.every(
    (record) =>
      record.organizationId === targetOrganizationId &&
      grant.data_scopes.some((scope) =>
        scopeMatches(scope, record, actor, grant),
      ),
  );
}

function evaluateRecordChecks({ userId, organizationId, teamIds = [], checks }, grants) {
  const firstGrant = grants[0];
  const actor = {
    userId,
    organizationId,
    teamIds,
    roleIds: firstGrant
      ? [...(firstGrant.actor_role_ids || []), ...(firstGrant.actor_role_names || [])]
      : [],
  };
  return checks.map((check) =>
    grants.some(
      (grant) =>
        grant.permission_code === check.permission &&
        roleGrantCoversCheck(grant, check, actor),
    ),
  );
}

function filterAuthorizedRecords(records, decisions) {
  if (records.length !== decisions.length) {
    throw new Error('Record authorization decisions must align with the candidate records.');
  }
  return records.filter((record, index) => decisions[index]);
}

async function checkRecordAccessBulk({ userId, organizationId, teamIds = [], checks }) {
  const permissions = [...new Set(checks.map((check) => check.permission))];
  for (const permission of permissions) {
    if (!(await permissionCodeExists(permission))) {
      throw fromCode('AUTHZ_UNKNOWN_PERMISSION', `Unknown permission code: ${permission}`);
    }
  }

  const { rows: grants } = await getPool().query(
    `SELECT DISTINCT
        r.id AS role_id,
        r.name,
        r.is_system_role,
        r.data_scopes,
        ur.organization_id AS assignment_organization_id,
        p.code AS permission_code,
        ARRAY(
          SELECT DISTINCT subject_role.id::text
            FROM user_roles subject_assignment
            JOIN roles subject_role ON subject_role.id = subject_assignment.role_id
           WHERE subject_assignment.user_id = ur.user_id
             AND (
               subject_assignment.organization_id = $3
               OR (
                 subject_role.name = 'PLATFORM_ADMIN'
                 AND subject_role.is_system_role = TRUE
                 AND subject_role.organization_id IS NULL
               )
             )
        ) AS actor_role_ids,
        ARRAY(
          SELECT DISTINCT subject_role.name
            FROM user_roles subject_assignment
            JOIN roles subject_role ON subject_role.id = subject_assignment.role_id
           WHERE subject_assignment.user_id = ur.user_id
             AND (
               subject_assignment.organization_id = $3
               OR (
                 subject_role.name = 'PLATFORM_ADMIN'
                 AND subject_role.is_system_role = TRUE
                 AND subject_role.organization_id IS NULL
               )
             )
        ) AS actor_role_names
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       JOIN role_permissions rp ON rp.role_id = r.id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = $1
        AND p.code = ANY($2::text[])
        AND (
          ur.organization_id = $3
          OR (r.name = 'PLATFORM_ADMIN' AND r.is_system_role = TRUE AND r.organization_id IS NULL)
        )`,
    [userId, permissions, organizationId],
  );

  return evaluateRecordChecks({ userId, organizationId, teamIds, checks }, grants);
}

async function checkRecordAccess(input) {
  const [allowed] = await checkRecordAccessBulk({
    ...input,
    checks: [{ permission: input.permission, recordChain: input.recordChain }],
  });
  return allowed;
}

module.exports = {
  checkRecordAccess,
  checkRecordAccessBulk,
  evaluateRecordChecks,
  filterAuthorizedRecords,
  roleGrantCoversCheck,
};
