const { getPool } = require('../db/pool');
const { fromCode } = require('../errors/AppError');
const { permissionCodeExists } = require('./permissionService');
const permissionService = require('./permissionService');
const permissionCache = require('../cache/permissionCache');

const PLATFORM_ONLY_PERMISSIONS = new Set([
  'ORG_CREATE',
  'ORG_ARCHIVE',
  'ORG_LIST',
  'ORG_READ_ALL',
  'ORG_UPDATE_ALL',
  'ORG_SUSPEND',
  'PLATFORM_ADMIN_ASSIGN',
]);

const FRONTEND_ROLE_IDS = Object.freeze({
  PLATFORM_ADMIN: 'role-platform-admin',
  ORG_ADMIN: 'role-org-admin',
  SECURITY_ANALYST: 'role-security-analyst',
  CASE_MANAGER: 'role-case-manager',
  WORKFLOW_MANAGER: 'role-workflow-manager',
  APPROVAL_MANAGER: 'role-approval-manager',
  COMPLIANCE_ANALYST: 'role-compliance-analyst',
  AUDITOR: 'role-auditor',
  STANDARD_USER: 'role-standard-user',
});

async function assertCanManagePlatformPermissions(organizationId, actorId, codes) {
  if (!codes.some((code) => PLATFORM_ONLY_PERMISSIONS.has(code))) return;
  const allowed = actorId
    ? await permissionService.checkPermission({
        userId: actorId,
        organizationId,
        permission: 'PLATFORM_ADMIN_ASSIGN',
      })
    : false;
  if (!allowed) {
    throw fromCode('AUTHZ_FORBIDDEN', 'Only a Platform Administrator may grant platform permissions.');
  }
}

function assertCustomRoleScopes(dataScopes) {
  if (dataScopes && dataScopes.includes('platform')) {
    throw fromCode('AUTHZ_FORBIDDEN', 'Platform scope is reserved for the immutable PLATFORM_ADMIN role.');
  }
}

async function attachPermissions(pool, role) {
  const { rows } = await pool.query(
    `SELECT p.id, p.code FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = $1
      ORDER BY p.code`,
    [role.id],
  );
  return {
    id: role.id,
    name: role.name,
    description: role.description || '',
    organizationId: role.organization_id,
    isSystemRole: role.is_system_role,
    frontendRoleId: FRONTEND_ROLE_IDS[role.name] || null,
    dataScopes: role.data_scopes || [],
    permissionIds: rows.map((row) => row.id),
    permissions: rows.map((r) => r.code),
  };
}

/** GET /api/v1/rbac/roles - global system roles + this tenant's own custom roles, never another tenant's. */
async function listRoles(organizationId) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM roles WHERE organization_id IS NULL OR organization_id = $1 ORDER BY name`,
    [organizationId],
  );
  return Promise.all(rows.map((role) => attachPermissions(pool, role)));
}

async function searchRoles(organizationId, { q, page, size }) {
  const pool = getPool();
  const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const prefix = `${q.replace(/[\\%_]/g, '\\$&')}%`;
  const scope = '(organization_id IS NULL OR organization_id = $1)';
  const count = await pool.query(
    `SELECT count(*)::int AS total
       FROM roles
      WHERE ${scope} AND (name ILIKE $2 ESCAPE E'\\\\' OR description ILIKE $2 ESCAPE E'\\\\')`,
    [organizationId, pattern],
  );
  const rows = await pool.query(
    `SELECT *
       FROM roles
      WHERE ${scope} AND (name ILIKE $2 ESCAPE E'\\\\' OR description ILIKE $2 ESCAPE E'\\\\')
      ORDER BY CASE
          WHEN lower(name) = lower($3) OR lower(description) = lower($3) THEN 0
          WHEN lower(name) LIKE lower($4) OR lower(description) LIKE lower($4) THEN 1
          ELSE 2
        END, name, id
      LIMIT $5 OFFSET $6`,
    [organizationId, pattern, q, prefix, size, page * size],
  );
  return {
    content: await Promise.all(rows.rows.map((role) => attachPermissions(pool, role))),
    page,
    size,
    totalElements: count.rows[0].total,
    totalPages: Math.ceil(count.rows[0].total / size),
  };
}

/**
 * GET /api/v1/rbac/roles/{id} - a custom role belonging to a different
 * tenant is treated identically to a nonexistent role (anti-enumeration,
 * Contract §6).
 */
async function getRoleById(organizationId, roleId) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM roles
      WHERE id = $1 AND (organization_id IS NULL OR organization_id = $2)
      FOR UPDATE`,
    [roleId, organizationId],
  );
  if (rows.length === 0) {
    throw fromCode('NOT_FOUND', 'Role not found.');
  }
  return attachPermissions(pool, rows[0]);
}

async function resolveAssignmentRoleReferences({ organizationId, roleReferences }) {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, name, organization_id, is_system_role
       FROM roles
      WHERE organization_id IS NULL OR organization_id = $1
      ORDER BY organization_id NULLS FIRST`,
    [organizationId],
  );
  return roleReferences.map((reference) => {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference);
    const matches = rows.filter((role) => uuid
      ? role.id.toLowerCase() === reference.toLowerCase()
      : role.name.toLowerCase() === reference.toLowerCase());
    if (matches.length !== 1) return { reference, id: null };
    const role = matches[0];
    return {
      reference,
      id: role.id,
      name: role.name,
      organizationId: role.organization_id,
      isSystemRole: role.is_system_role,
    };
  });
}

async function validatePermissionCodes(codes) {
  for (const code of codes) {
    if (!(await permissionCodeExists(code))) {
      throw fromCode('AUTHZ_UNKNOWN_PERMISSION', `Unknown permission code: ${code}`);
    }
  }
}

async function permissionCodesFromIds(ids) {
  const uniqueIds = [...new Set(ids || [])];
  if (uniqueIds.length === 0) return [];

  const { rows } = await getPool().query(
    'SELECT id, code FROM permissions WHERE id = ANY($1::uuid[])',
    [uniqueIds],
  );
  if (rows.length !== uniqueIds.length) {
    throw fromCode('AUTHZ_UNKNOWN_PERMISSION', 'One or more permission IDs are unknown.');
  }
  return rows.map((row) => row.code);
}

async function resolvePermissionCodes({ permissionCodes, permissionIds }) {
  if (permissionIds !== undefined) return permissionCodesFromIds(permissionIds);
  return [...new Set(permissionCodes || [])];
}

/** POST /api/v1/rbac/roles - always scoped to the caller's own tenant. */
async function createRole(
  organizationId,
  { name, description, dataScopes, permissionCodes: rawCodes, permissionIds },
  actorId,
) {
  // Duplicate codes or IDs are de-duplicated, not an error.
  const permissionCodes = await resolvePermissionCodes({ permissionCodes: rawCodes, permissionIds });
  await validatePermissionCodes(permissionCodes);
  assertCustomRoleScopes(dataScopes);
  await assertCanManagePlatformPermissions(organizationId, actorId, permissionCodes);

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const conflict = await client.query(
      `SELECT 1 FROM roles WHERE name = $1 AND (organization_id IS NULL OR organization_id = $2)`,
      [name, organizationId],
    );
    if (conflict.rows.length > 0) {
      throw fromCode('AUTHZ_ROLE_NAME_CONFLICT', `A role named "${name}" already exists in this tenant.`);
    }

    const {
      rows: [role],
    } = await client.query(
      `INSERT INTO roles (organization_id, name, description, is_system_role, data_scopes)
       VALUES ($1, $2, $3, FALSE, $4::text[]) RETURNING *`,
      [organizationId, name, description || null, dataScopes || ['related']],
    );

    for (const code of permissionCodes || []) {
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, id FROM permissions WHERE code = $2`,
        [role.id, code],
      );
    }

    await client.query('COMMIT');
    return attachPermissions(pool, role);
  } catch (err) {
    await client.query('ROLLBACK');
    // Same check-then-insert race as role assignment: the partial unique
    // indexes are the real guard, so surface their violation as the 409 the
    // pre-check would have produced rather than a 500.
    if (err.code === '23505') {
      throw fromCode('AUTHZ_ROLE_NAME_CONFLICT', 'A role with that name already exists in this tenant.');
    }
    throw err;
  } finally {
    client.release();
  }
}

async function assertRoleEditable(pool, organizationId, roleId) {
  const { rows } = await pool.query(
    `SELECT * FROM roles WHERE id = $1 AND (organization_id IS NULL OR organization_id = $2)`,
    [roleId, organizationId],
  );
  if (rows.length === 0) {
    throw fromCode('NOT_FOUND', 'Role not found.');
  }
  if (rows[0].is_system_role) {
    throw fromCode('AUTHZ_SYSTEM_ROLE_IMMUTABLE', 'System roles cannot be modified.');
  }
  return rows[0];
}

/**
 * PATCH /api/v1/rbac/roles/{id}. Invalidates the permission cache for every
 * user who holds this role (Contract §10) - a permission-set edit must not
 * leave stale grants cached for up to 60 seconds after being tightened.
 */
async function updateRole(
  organizationId,
  roleId,
  { name, description, dataScopes, permissionCodes: rawCodes, permissionIds },
  actorId,
) {
  const permissionCodes =
    rawCodes !== undefined || permissionIds !== undefined
      ? await resolvePermissionCodes({ permissionCodes: rawCodes, permissionIds })
      : undefined;
  const pool = getPool();

  if (permissionCodes !== undefined) {
    await validatePermissionCodes(permissionCodes);
  }
  assertCustomRoleScopes(dataScopes);
  await assertCanManagePlatformPermissions(organizationId, actorId, permissionCodes || []);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await assertRoleEditable(client, organizationId, roleId);

    if (name !== undefined) {
      const conflict = await client.query(
        `SELECT 1 FROM roles WHERE name = $1 AND id != $2 AND (organization_id IS NULL OR organization_id = $3)`,
        [name, roleId, organizationId],
      );
      if (conflict.rows.length > 0) {
        throw fromCode('AUTHZ_ROLE_NAME_CONFLICT', `A role named "${name}" already exists in this tenant.`);
      }
    }

    const {
      rows: [updated],
    } = await client.query(
      `UPDATE roles SET
         name = COALESCE($1, name),
         description = COALESCE($2, description),
         data_scopes = COALESCE($3::text[], data_scopes),
         updated_at = now()
       WHERE id = $4 RETURNING *`,
      [name ?? null, description ?? null, dataScopes ?? null, roleId],
    );

    if (permissionCodes) {
      await client.query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
      for (const code of permissionCodes) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           SELECT $1, id FROM permissions WHERE code = $2`,
          [roleId, code],
        );
      }
    }

    const affectedUsers = await client.query('SELECT DISTINCT user_id FROM user_roles WHERE role_id = $1', [
      roleId,
    ]);

    await client.query('COMMIT');

    await permissionCache.invalidateMany(
      organizationId,
      affectedUsers.rows.map((r) => r.user_id),
    );

    return attachPermissions(pool, updated);
  } catch (err) {
    await client.query('ROLLBACK');
    // Same check-then-insert race as role assignment: the partial unique
    // indexes are the real guard, so surface their violation as the 409 the
    // pre-check would have produced rather than a 500.
    if (err.code === '23505') {
      throw fromCode('AUTHZ_ROLE_NAME_CONFLICT', 'A role with that name already exists in this tenant.');
    }
    throw err;
  } finally {
    client.release();
  }
}

/** DELETE /api/v1/rbac/roles/{id} - cascades to user_roles (Contract §6). */
async function deleteRole(organizationId, roleId) {
  const pool = getPool();
  const client = await pool.connect();
  let affectedUserIds;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT * FROM roles
        WHERE id = $1 AND (organization_id IS NULL OR organization_id = $2)
        FOR UPDATE`,
      [roleId, organizationId],
    );
    if (rows.length === 0) throw fromCode('NOT_FOUND', 'Role not found.');
    if (rows[0].is_system_role) {
      throw fromCode('AUTHZ_SYSTEM_ROLE_IMMUTABLE', 'System roles cannot be modified.');
    }

    const affectedUsers = await client.query(
      'SELECT DISTINCT user_id FROM user_roles WHERE role_id = $1',
      [roleId],
    );
    affectedUserIds = affectedUsers.rows.map((row) => row.user_id);
    await client.query('DELETE FROM roles WHERE id = $1', [roleId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await permissionCache.invalidateMany(organizationId, affectedUserIds);
}

module.exports = {
  listRoles,
  searchRoles,
  getRoleById,
  resolveAssignmentRoleReferences,
  createRole,
  updateRole,
  deleteRole,
};
