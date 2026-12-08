const { randomUUID } = require('node:crypto');
const { getPool } = require('../db/pool');
const { fromCode } = require('../errors/AppError');
const permissionCache = require('../cache/permissionCache');
const permissionService = require('./permissionService');

const EVENT_TOPICS = {
  UserRoleAssigned: 'resolve.user.roleassigned',
  UserRoleRevoked: 'resolve.user.rolerevoked',
};
const ORG_ADMIN_ROLE_NAME = 'ORG_ADMIN';

function buildAuditEvent({
  eventType,
  organizationId,
  actorId,
  userId,
  metadata,
  requestId,
  traceId,
}) {
  return {
    eventId: randomUUID(),
    eventType,
    eventVersion: 1,
    tenantId: organizationId,
    actorId: actorId || null,
    resourceType: 'USER',
    resourceId: userId,
    timestamp: new Date().toISOString(),
    ...(requestId ? { requestId } : {}),
    ...(traceId ? { traceId } : {}),
    metadata,
  };
}

async function enqueueAuditEvent(client, event) {
  await client.query(
    `INSERT INTO audit_outbox
       (organization_id, topic, aggregate_type, aggregate_id, event_type, payload)
     VALUES ($1, $2, 'USER', $3, $4, $5)`,
    [
      event.tenantId,
      EVENT_TOPICS[event.eventType],
      event.resourceId,
      event.eventType,
      event,
    ],
  );
}

async function lockUserAssignments(client, organizationId, userId) {
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1 || \':\' || $2, 0))',
    [organizationId, userId],
  );
}

async function lockOrganizationAdminAssignments(client, organizationId) {
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtextextended('org-admin:' || $1, 0))`,
    [organizationId],
  );
}

/** GET /api/v1/rbac/users/{userId}/roles */
async function listUserRoles(organizationId, userId) {
  const { rows } = await getPool().query(
    `SELECT r.id, r.name, r.organization_id, r.is_system_role, ur.is_primary
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.organization_id = $1 AND ur.user_id = $2
      ORDER BY ur.is_primary DESC, r.name`,
    [organizationId, userId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    organizationId: row.organization_id,
    isSystemRole: row.is_system_role,
    isPrimary: row.is_primary,
  }));
}

async function ensureOrganizationAdminRole(organizationId, userId, requestId, traceId) {
  const pool = getPool();
  const role = await pool.query(
    `SELECT id FROM roles
      WHERE name = $1 AND organization_id IS NULL AND is_system_role = TRUE`,
    [ORG_ADMIN_ROLE_NAME],
  );
  if (role.rowCount === 0) throw new Error('The system ORG_ADMIN role is not seeded');

  const existing = await listUserRoles(organizationId, userId);
  const assigned = existing.find((assignment) => assignment.id === role.rows[0].id);
  if (assigned) return assigned;

  try {
    await assignRole(organizationId, userId, role.rows[0].id, null, false, requestId, traceId);
  } catch (error) {
    if (error.code !== 'AUTHZ_ROLE_ALREADY_ASSIGNED') throw error;
  }
  const assignments = await listUserRoles(organizationId, userId);
  const result = assignments.find((assignment) => assignment.id === role.rows[0].id);
  if (!result) throw new Error('Failed to provision the ORG_ADMIN role');
  return result;
}

/** POST /api/v1/rbac/users/{userId}/roles */
async function assignRole(
  organizationId,
  userId,
  roleId,
  assignedBy,
  requestedPrimary,
  requestId,
  traceId,
) {
  const pool = getPool();
  const client = await pool.connect();
  let assignment;
  try {
    await client.query('BEGIN');
    await lockUserAssignments(client, organizationId, userId);

    const roleCheck = await client.query(
      `SELECT name, organization_id, is_system_role
         FROM roles
        WHERE id = $1 AND (organization_id IS NULL OR organization_id = $2)`,
      [roleId, organizationId],
    );
    if (roleCheck.rowCount === 0) throw fromCode('NOT_FOUND', 'Role not found.');
    if (
      roleCheck.rows[0].name === ORG_ADMIN_ROLE_NAME &&
      roleCheck.rows[0].organization_id === null &&
      roleCheck.rows[0].is_system_role
    ) {
      await lockOrganizationAdminAssignments(client, organizationId);
    }
    if (
      roleCheck.rows[0].name === 'PLATFORM_ADMIN' &&
      roleCheck.rows[0].organization_id === null &&
      roleCheck.rows[0].is_system_role
    ) {
      const mayAssignPlatformAdmin = assignedBy
        ? await permissionService.checkPermission({
            userId: assignedBy,
            organizationId,
            permission: 'PLATFORM_ADMIN_ASSIGN',
          })
        : false;
      if (!mayAssignPlatformAdmin) {
        throw fromCode('AUTHZ_FORBIDDEN', 'Only a Platform Administrator may assign this role.');
      }
    }

    const existing = await client.query(
      'SELECT 1 FROM user_roles WHERE user_id = $1 AND organization_id = $2 AND role_id = $3',
      [userId, organizationId, roleId],
    );
    if (existing.rowCount > 0) {
      throw fromCode('AUTHZ_ROLE_ALREADY_ASSIGNED', 'User already holds this role.');
    }

    const currentPrimary = await client.query(
      'SELECT role_id FROM user_roles WHERE user_id = $1 AND organization_id = $2 AND is_primary = TRUE FOR UPDATE',
      [userId, organizationId],
    );
    const isPrimary = requestedPrimary === true || currentPrimary.rowCount === 0;
    if (isPrimary && currentPrimary.rowCount > 0) {
      await client.query(
        'UPDATE user_roles SET is_primary = FALSE WHERE user_id = $1 AND organization_id = $2 AND is_primary = TRUE',
        [userId, organizationId],
      );
    }

    const result = await client.query(
      `INSERT INTO user_roles (user_id, organization_id, role_id, assigned_by, is_primary)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING user_id, organization_id, role_id, assigned_by, assigned_at, is_primary`,
      [userId, organizationId, roleId, assignedBy || null, isPrimary],
    );
    assignment = result.rows[0];
    const event = buildAuditEvent({
      eventType: 'UserRoleAssigned',
      organizationId,
      actorId: assignedBy,
      userId,
      metadata: { userId, roleId, isPrimary },
      requestId,
      traceId,
    });
    await enqueueAuditEvent(client, event);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      throw fromCode('AUTHZ_ROLE_ALREADY_ASSIGNED', 'User already holds this role.');
    }
    throw error;
  } finally {
    client.release();
  }

  await permissionCache.invalidate(organizationId, userId);
  return {
    userId: assignment.user_id,
    organizationId: assignment.organization_id,
    roleId: assignment.role_id,
    assignedBy: assignment.assigned_by,
    assignedAt: assignment.assigned_at,
    isPrimary: assignment.is_primary,
  };
}

/** DELETE /api/v1/rbac/users/{userId}/roles/{roleId} */
async function revokeRole(organizationId, userId, roleId, revokedBy, requestId, traceId) {
  const pool = getPool();
  const client = await pool.connect();
  let found = false;
  try {
    await client.query('BEGIN');
    await lockUserAssignments(client, organizationId, userId);
    const roleCheck = await client.query(
      `SELECT name, organization_id, is_system_role
         FROM roles
        WHERE id = $1 AND (organization_id IS NULL OR organization_id = $2)`,
      [roleId, organizationId],
    );
    if (roleCheck.rowCount === 0) throw fromCode('NOT_FOUND', 'Role assignment not found.');
    if (
      roleCheck.rows[0].name === ORG_ADMIN_ROLE_NAME &&
      roleCheck.rows[0].organization_id === null &&
      roleCheck.rows[0].is_system_role
    ) {
      await lockOrganizationAdminAssignments(client, organizationId);
    }

    const result = await client.query(
      `DELETE FROM user_roles
       WHERE user_id = $1 AND organization_id = $2 AND role_id = $3
       RETURNING is_primary`,
      [userId, organizationId, roleId],
    );
    if (result.rowCount === 0) throw fromCode('NOT_FOUND', 'Role assignment not found.');
    found = true;

    if (
      roleCheck.rows[0].name === ORG_ADMIN_ROLE_NAME &&
      roleCheck.rows[0].organization_id === null &&
      roleCheck.rows[0].is_system_role
    ) {
      const { rows } = await client.query(
        `SELECT COUNT(DISTINCT ur.user_id)::int AS count
           FROM user_roles ur
           JOIN roles role ON role.id = ur.role_id
          WHERE ur.organization_id = $1
            AND role.name = $2
            AND role.organization_id IS NULL
            AND role.is_system_role = TRUE`,
        [organizationId, ORG_ADMIN_ROLE_NAME],
      );
      if (rows[0].count === 0) {
        throw fromCode(
          'AUTHZ_LAST_ORG_ADMIN',
          'The last organization administrator cannot be removed. Assign another administrator first.',
        );
      }
    }

    let promotedRoleId = null;
    if (result.rows[0].is_primary) {
      const promotion = await client.query(
        `UPDATE user_roles
         SET is_primary = TRUE
         WHERE user_id = $1
           AND organization_id = $2
           AND role_id = (
             SELECT role_id
             FROM user_roles
             WHERE user_id = $1 AND organization_id = $2
             ORDER BY assigned_at, role_id
             LIMIT 1
           )
         RETURNING role_id`,
        [userId, organizationId],
      );
      if (promotion.rowCount > 0) promotedRoleId = promotion.rows[0].role_id;
    }

    const event = buildAuditEvent({
      eventType: 'UserRoleRevoked',
      organizationId,
      actorId: revokedBy,
      userId,
      metadata: { userId, roleId, wasPrimary: result.rows[0].is_primary, promotedRoleId },
      requestId,
      traceId,
    });
    await enqueueAuditEvent(client, event);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  if (found) await permissionCache.invalidate(organizationId, userId);
}

module.exports = { listUserRoles, assignRole, revokeRole, ensureOrganizationAdminRole };
