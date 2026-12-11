const { createHash } = require('node:crypto');
const { pool } = require('../db/pool');
const { HttpError } = require('../middleware/errorHandler');
const { enqueueAuditEvent } = require('../audit/eventOutbox');

const USER_SELECT = `
  SELECT u.id, u.organization_id, u.email, u.username, u.full_name, u.status,
         u.created_at, u.updated_at,
         memberships.primary_team_id,
         COALESCE(memberships.team_ids, ARRAY[]::uuid[]) AS team_ids
  FROM users u
  LEFT JOIN LATERAL (
    SELECT
      (array_agg(tm.team_id ORDER BY tm.is_primary DESC, tm.joined_at DESC, tm.team_id))[1]
        AS primary_team_id,
      array_agg(tm.team_id ORDER BY tm.is_primary DESC, tm.joined_at DESC, tm.team_id)
        AS team_ids
    FROM team_members tm
    JOIN teams t
      ON t.id = tm.team_id
     AND t.organization_id = u.organization_id
     AND t.status = 'ACTIVE'
    WHERE tm.user_id = u.id
      AND tm.left_at IS NULL
  ) memberships ON TRUE
`;

function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    organizationId: row.organization_id,
    email: row.email,
    username: row.username,
    name: row.full_name,
    fullName: row.full_name,
    status: row.status,
    displayStatus: row.status === 'ACTIVE' ? 'active' : 'disabled',
    teamId: row.primary_team_id || null,
    teamIds: row.team_ids || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toInternalLookupUser(row) {
  return row ? { id: row.id, organizationId: row.organization_id, status: row.status } : null;
}

function toInternalStatusUser(row) {
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        email: row.email,
        fullName: row.full_name,
        status: row.status,
      }
    : null;
}

function isUniqueViolation(err) {
  return Boolean(err && err.code === '23505');
}

async function findPublicUser(executor, id, organizationId, lock = false) {
  const result = await executor.query(
    `${USER_SELECT}
     WHERE u.id = $1 AND u.organization_id = $2${lock ? ' FOR UPDATE OF u' : ''}`,
    [id, organizationId],
  );
  return toPublicUser(result.rows[0]);
}

async function provisionInitialAdmin({ organizationId, email, fullName }) {
  const existing = await findForInternalLookup({ organizationId, email });
  if (existing) {
    if (existing.status !== 'ACTIVE') {
      throw new HttpError(409, 'USER_INACTIVE', 'The initial administrator account is not active');
    }
    return { profile: await findByIdInOrg(existing.id, organizationId), created: false };
  }

  try {
    const profile = await insertUser({
      organizationId,
      email,
      fullName,
      status: 'ACTIVE',
      teamId: null,
      actorId: null,
    });
    return { profile, created: true };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await findForInternalLookup({ organizationId, email });
    if (!raced || raced.status !== 'ACTIVE') throw error;
    return { profile: await findByIdInOrg(raced.id, organizationId), created: false };
  }
}

async function insertUser({
  organizationId,
  email,
  username,
  fullName,
  status,
  teamId,
  actorId,
  requestId,
  traceId,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (teamId) {
      const team = await client.query(
        'SELECT status FROM teams WHERE id = $1 AND organization_id = $2 FOR UPDATE',
        [teamId, organizationId],
      );
      if (team.rowCount === 0) throw new HttpError(404, 'TEAM_NOT_FOUND', 'Team not found');
      if (team.rows[0].status !== 'ACTIVE') {
        throw new HttpError(409, 'TEAM_INACTIVE', 'Cannot add a user to an inactive team');
      }
    }

    const result = await client.query(
      `INSERT INTO users (organization_id, email, username, full_name, status)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [
        organizationId,
        email,
        username || `usr_${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 24)}`,
        fullName,
        status,
      ],
    );
    const userId = result.rows[0].id;

    await enqueueAuditEvent(client, {
      organizationId,
      actorId,
      resourceType: 'USER',
      resourceId: userId,
      eventType: 'UserCreated',
      metadata: { userId, status },
      requestId,
      traceId,
    });

    if (teamId) {
      await client.query(
        `INSERT INTO team_members (team_id, user_id, is_primary)
         VALUES ($1, $2, TRUE)`,
        [teamId, userId],
      );
      await enqueueAuditEvent(client, {
        organizationId,
        actorId,
        resourceType: 'TEAM',
        resourceId: teamId,
        eventType: 'TeamMemberAdded',
        metadata: { teamId, userId, isPrimary: true },
        requestId,
        traceId,
      });
    }

    const user = await findPublicUser(client, userId, organizationId);
    await client.query('COMMIT');
    return user;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findByIdInOrg(id, organizationId) {
  return findPublicUser(pool, id, organizationId);
}

async function listUsers({
  organizationId,
  email,
  username,
  q,
  status,
  teamId,
  limit,
  offset,
  sortColumn,
  sortDirection,
}) {
  const conditions = ['u.organization_id = $1'];
  const params = [organizationId];
  if (email) {
    params.push(email);
    conditions.push(`u.email = $${params.length}`);
  }
  if (username) {
    params.push(username);
    conditions.push(`u.username = $${params.length}`);
  }
  if (q) {
    const escaped = q.replace(/[\\%_]/g, '\\$&');
    params.push(`%${escaped}%`);
    const searchIndex = params.length;
    conditions.push(
      `(u.full_name ILIKE $${searchIndex} ESCAPE E'\\\\' OR
        u.email ILIKE $${searchIndex} ESCAPE E'\\\\' OR
        u.username ILIKE $${searchIndex} ESCAPE E'\\\\')`,
    );
  }
  if (status === 'disabled') {
    conditions.push("u.status IN ('INACTIVE', 'SUSPENDED')");
  } else if (status === 'active') {
    conditions.push("u.status = 'ACTIVE'");
  } else if (status) {
    params.push(status);
    conditions.push(`u.status = $${params.length}`);
  }
  if (teamId) {
    params.push(teamId);
    conditions.push(
      `EXISTS (
         SELECT 1
         FROM team_members tm
         JOIN teams t ON t.id = tm.team_id
         WHERE tm.user_id = u.id
           AND tm.left_at IS NULL
           AND t.status = 'ACTIVE'
           AND t.organization_id = u.organization_id
           AND tm.team_id = $${params.length}
       )`,
    );
  }
  const where = conditions.join(' AND ');
  const countParams = [...params];
  let orderBy = `u.${sortColumn} ${sortDirection}`;
  if (q) {
    const rankQuery = q.replace(/[\\%_]/g, '\\$&').toLowerCase();
    params.push(q.toLowerCase(), `${rankQuery}%`);
    const exactIndex = params.length - 1;
    const prefixIndex = params.length;
    orderBy = `CASE
        WHEN lower(u.full_name) = $${exactIndex} OR lower(u.email) = $${exactIndex} OR lower(u.username) = $${exactIndex} THEN 0
        WHEN lower(u.full_name) LIKE $${prefixIndex} OR lower(u.email) LIKE $${prefixIndex} OR lower(u.username) LIKE $${prefixIndex} THEN 1
        ELSE 2
      END, u.${sortColumn} ${sortDirection}`;
  }
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM users u WHERE ${where}`,
    countParams,
  );
  const rows = await pool.query(
    `${USER_SELECT}
     WHERE ${where}
    ORDER BY ${orderBy}, u.id
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return { rows: rows.rows.map(toPublicUser), totalElements: count.rows[0].total };
}

async function listApprovalApprovers({ organizationId, limit, offset }) {
  const [count, rows] = await Promise.all([
    pool.query(
      "SELECT COUNT(*)::int AS total FROM users WHERE organization_id = $1 AND status = 'ACTIVE'",
      [organizationId],
    ),
    pool.query(
      `SELECT id, full_name AS name
       FROM users
       WHERE organization_id = $1 AND status = 'ACTIVE'
       ORDER BY full_name, id
       LIMIT $2 OFFSET $3`,
      [organizationId, limit, offset],
    ),
  ]);
  return { rows: rows.rows, totalElements: count.rows[0].total };
}

async function updateUser(id, organizationId, fields, auditContext) {
  const columns = {
    email: 'email',
    username: 'username',
    fullName: 'full_name',
    status: 'status',
  };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await findPublicUser(client, id, organizationId, true);
    if (!existing) {
      await client.query('COMMIT');
      return null;
    }

    const before = {
      email: existing.email,
      username: existing.username,
      fullName: existing.fullName,
      status: existing.status,
    };
    const changedFields = Object.keys(fields).filter((field) => before[field] !== fields[field]);
    if (changedFields.length === 0) {
      await client.query('COMMIT');
      return existing;
    }

    const sets = [];
    const params = [];
    for (const [field, column] of Object.entries(columns)) {
      if (fields[field] !== undefined) {
        params.push(fields[field]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    sets.push('updated_at = now()');
    params.push(id, organizationId);
    await client.query(
      `UPDATE users
       SET ${sets.join(', ')}
       WHERE id = $${params.length - 1} AND organization_id = $${params.length}`,
      params,
    );

    const updated = await findPublicUser(client, id, organizationId);
    const { actorId, requestId, traceId } = auditContext;
    if (before.status !== updated.status) {
      await enqueueAuditEvent(client, {
        organizationId,
        actorId,
        resourceType: 'USER',
        resourceId: id,
        eventType: 'UserStatusChanged',
        metadata: { userId: id, previousStatus: before.status, newStatus: updated.status },
        requestId,
        traceId,
      });
    }
    const profileFields = changedFields.filter((field) => field !== 'status');
    if (profileFields.length > 0) {
      await enqueueAuditEvent(client, {
        organizationId,
        actorId,
        resourceType: 'USER',
        resourceId: id,
        eventType: 'UserUpdated',
        metadata: { userId: id, changedFields: profileFields },
        requestId,
        traceId,
      });
    }

    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findForInternalLookup({ organizationId, email }) {
  const result = await pool.query(
    'SELECT id, organization_id, status FROM users WHERE organization_id = $1 AND email = $2',
    [organizationId, email],
  );
  return toInternalLookupUser(result.rows[0]);
}

async function findCredentialRecordById(id) {
  const result = await pool.query(
    'SELECT organization_id, status, password_hash FROM users WHERE id = $1',
    [id],
  );
  const row = result.rows[0];
  return row
    ? { organizationId: row.organization_id, status: row.status, passwordHash: row.password_hash }
    : null;
}

async function updatePasswordHash(id, passwordHash) {
  const result = await pool.query(
    'UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2',
    [passwordHash, id],
  );
  return result.rowCount > 0;
}

async function findInternalStatusById(id) {
  const result = await pool.query(
    'SELECT id, organization_id, email, full_name, status FROM users WHERE id = $1',
    [id],
  );
  return toInternalStatusUser(result.rows[0]);
}

async function findAssignmentTargets(organizationId, userIds) {
  const result = await pool.query(
    `SELECT id, organization_id, status
       FROM users
      WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
    [organizationId, userIds],
  );
  return result.rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    status: row.status,
  }));
}

async function recordInvitationRequested({ organizationId, userId, actorId, deliveryStatus, requestId, traceId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await enqueueAuditEvent(client, {
      organizationId,
      actorId,
      resourceType: 'USER',
      resourceId: userId,
      eventType: 'UserInvitationRequested',
      metadata: { userId, deliveryStatus },
      requestId,
      traceId,
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  insertUser,
  provisionInitialAdmin,
  findByIdInOrg,
  listUsers,
  listApprovalApprovers,
  updateUser,
  findForInternalLookup,
  findCredentialRecordById,
  updatePasswordHash,
  findInternalStatusById,
  findAssignmentTargets,
  recordInvitationRequested,
  isUniqueViolation,
  toPublicUser,
};
