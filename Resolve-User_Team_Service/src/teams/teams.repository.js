const { pool } = require('../db/pool');
const { HttpError } = require('../middleware/errorHandler');
const { enqueueAuditEvent } = require('../audit/eventOutbox');

const TEAM_COLUMNS = 'id, organization_id, name, description, status, created_at, updated_at';

function toTeam(row) {
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        name: row.name,
        description: row.description,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function toTeamMember(row) {
  return row
    ? {
        teamId: row.team_id,
        userId: row.user_id,
        joinedAt: row.joined_at,
        isPrimary: row.is_primary,
      }
    : null;
}

function toTeamMemberUser(row) {
  return row
    ? {
        userId: row.user_id,
        fullName: row.full_name,
        email: row.email,
        joinedAt: row.joined_at,
        isPrimary: row.is_primary,
      }
    : null;
}

function isUniqueViolation(err) {
  return Boolean(err && err.code === '23505');
}

async function insertTeam({ organizationId, name, description, actorId, requestId, traceId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO teams (organization_id, name, description)
       VALUES ($1, $2, $3)
       RETURNING ${TEAM_COLUMNS}`,
      [organizationId, name, description],
    );
    const team = toTeam(result.rows[0]);
    await enqueueAuditEvent(client, {
      organizationId,
      actorId,
      resourceType: 'TEAM',
      resourceId: team.id,
      eventType: 'TeamCreated',
      metadata: { teamId: team.id, name: team.name },
      requestId,
      traceId,
    });
    await client.query('COMMIT');
    return team;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findTeamByIdInOrg(id, organizationId) {
  const result = await pool.query(
    `SELECT ${TEAM_COLUMNS}
     FROM teams
     WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE'`,
    [id, organizationId],
  );
  return toTeam(result.rows[0]);
}

async function findAssignmentTargets(organizationId, teamIds) {
  const result = await pool.query(
    `SELECT id, organization_id, status
       FROM teams
      WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
    [organizationId, teamIds],
  );
  return result.rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    status: row.status,
  }));
}

async function listTeams({ organizationId, name, q, limit, offset, sortColumn, sortDirection }) {
  const conditions = ["organization_id = $1", "status = 'ACTIVE'"];
  const params = [organizationId];
  if (name) {
    params.push(name);
    conditions.push(`name = $${params.length}`);
  }
  if (q) {
    const escaped = q.replace(/[\\%_]/g, '\\$&');
    params.push(`%${escaped}%`);
    const searchIndex = params.length;
    conditions.push(
      `(name ILIKE $${searchIndex} ESCAPE E'\\\\' OR description ILIKE $${searchIndex} ESCAPE E'\\\\')`,
    );
  }
  const where = conditions.join(' AND ');
  const countParams = [...params];
  let orderBy = `${sortColumn} ${sortDirection}`;
  if (q) {
    const rankQuery = q.replace(/[\\%_]/g, '\\$&').toLowerCase();
    params.push(q.toLowerCase(), `${rankQuery}%`);
    const exactIndex = params.length - 1;
    const prefixIndex = params.length;
    orderBy = `CASE
        WHEN lower(name) = $${exactIndex} OR lower(description) = $${exactIndex} THEN 0
        WHEN lower(name) LIKE $${prefixIndex} OR lower(description) LIKE $${prefixIndex} THEN 1
        ELSE 2
      END, ${sortColumn} ${sortDirection}`;
  }
  const count = await pool.query(
    `SELECT COUNT(*)::int AS total FROM teams WHERE ${where}`,
    countParams,
  );
  const rows = await pool.query(
    `SELECT ${TEAM_COLUMNS}
     FROM teams
     WHERE ${where}
    ORDER BY ${orderBy}, id
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return { rows: rows.rows.map(toTeam), totalElements: count.rows[0].total };
}

async function updateTeam(id, organizationId, fields, auditContext) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT ${TEAM_COLUMNS}
       FROM teams
       WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE'
       FOR UPDATE`,
      [id, organizationId],
    );
    if (existing.rowCount === 0) {
      await client.query('COMMIT');
      return null;
    }

    const before = toTeam(existing.rows[0]);
    const changedFields = Object.keys(fields).filter((field) => before[field] !== fields[field]);
    if (changedFields.length === 0) {
      await client.query('COMMIT');
      return before;
    }

    const columns = { name: 'name', description: 'description' };
    const values = [];
    const sets = [];
    for (const [field, column] of Object.entries(columns)) {
      if (fields[field] !== undefined) {
        values.push(fields[field]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    values.push(id, organizationId);
    const result = await client.query(
      `UPDATE teams
       SET ${sets.join(', ')}, updated_at = now()
       WHERE id = $${values.length - 1} AND organization_id = $${values.length}
       RETURNING ${TEAM_COLUMNS}`,
      values,
    );
    const team = toTeam(result.rows[0]);
    await enqueueAuditEvent(client, {
      organizationId,
      actorId: auditContext.actorId,
      resourceType: 'TEAM',
      resourceId: id,
      eventType: 'TeamUpdated',
      metadata: { teamId: id, changedFields },
      requestId: auditContext.requestId,
      traceId: auditContext.traceId,
    });
    await client.query('COMMIT');
    return team;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function archiveTeam(id, organizationId, auditContext) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, name
       FROM teams
       WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE'
       FOR UPDATE`,
      [id, organizationId],
    );
    if (result.rowCount === 0) {
      await client.query('COMMIT');
      return false;
    }

    const members = await client.query(
      `SELECT user_id
       FROM team_members
       WHERE team_id = $1 AND left_at IS NULL
       FOR UPDATE`,
      [id],
    );
    if (members.rowCount > 0) {
      await client.query(
        'SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [members.rows.map((member) => member.user_id)],
      );
    }
    await client.query(
      `UPDATE teams
       SET status = 'INACTIVE', updated_at = now()
       WHERE id = $1 AND organization_id = $2`,
      [id, organizationId],
    );
    await client.query(
      `UPDATE team_members
       SET left_at = now(), is_primary = FALSE
       WHERE team_id = $1 AND left_at IS NULL`,
      [id],
    );

    for (const member of members.rows) {
      await client.query(
        `UPDATE team_members
         SET is_primary = TRUE
         WHERE id = (
           SELECT tm.id
           FROM team_members tm
           JOIN teams t ON t.id = tm.team_id
           WHERE tm.user_id = $1
             AND tm.left_at IS NULL
             AND t.status = 'ACTIVE'
             AND NOT EXISTS (
               SELECT 1 FROM team_members primary_tm
               JOIN teams primary_team ON primary_team.id = primary_tm.team_id
               WHERE primary_tm.user_id = $1
                 AND primary_tm.is_primary = TRUE
                 AND primary_tm.left_at IS NULL
                 AND primary_team.status = 'ACTIVE'
             )
           ORDER BY tm.joined_at, tm.team_id
           LIMIT 1
         )`,
        [member.user_id],
      );
    }

    await enqueueAuditEvent(client, {
      organizationId,
      actorId: auditContext.actorId,
      resourceType: 'TEAM',
      resourceId: id,
      eventType: 'TeamArchived',
      metadata: { teamId: id, name: result.rows[0].name, memberCount: members.rowCount },
      requestId: auditContext.requestId,
      traceId: auditContext.traceId,
    });
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findUserByIdInOrg(userId, organizationId) {
  const result = await pool.query(
    'SELECT id, status FROM users WHERE id = $1 AND organization_id = $2',
    [userId, organizationId],
  );
  return result.rows[0] || null;
}

async function isTeamMember(teamId, userId, organizationId) {
  const result = await pool.query(
    `SELECT 1
     FROM team_members tm
     JOIN teams t ON t.id = tm.team_id
     WHERE tm.team_id = $1
       AND tm.user_id = $2
       AND tm.left_at IS NULL
       AND t.status = 'ACTIVE'
       AND t.organization_id = $3`,
    [teamId, userId, organizationId],
  );
  return result.rowCount > 0;
}

async function addMember(teamId, userId, organizationId, auditContext) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const team = await client.query(
      "SELECT id FROM teams WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' FOR UPDATE",
      [teamId, organizationId],
    );
    if (team.rowCount === 0) throw new HttpError(404, 'TEAM_NOT_FOUND', 'Team not found');
    const user = await client.query(
      'SELECT id, status FROM users WHERE id = $1 AND organization_id = $2 FOR UPDATE',
      [userId, organizationId],
    );
    if (user.rowCount === 0) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
    if (user.rows[0].status !== 'ACTIVE') {
      throw new HttpError(409, 'USER_INACTIVE', 'Cannot add an inactive user to a team');
    }

    const primary = await client.query(
      `SELECT 1
       FROM team_members tm
       JOIN teams t ON t.id = tm.team_id
       WHERE tm.user_id = $1
         AND tm.is_primary = TRUE
         AND tm.left_at IS NULL
         AND t.status = 'ACTIVE'`,
      [userId],
    );
    const isPrimary = primary.rowCount === 0;
    const result = await client.query(
      `INSERT INTO team_members (team_id, user_id, is_primary)
       VALUES ($1, $2, $3)
       RETURNING team_id, user_id, joined_at, is_primary`,
      [teamId, userId, isPrimary],
    );
    await enqueueAuditEvent(client, {
      organizationId,
      actorId: auditContext.actorId,
      resourceType: 'TEAM',
      resourceId: teamId,
      eventType: 'TeamMemberAdded',
      metadata: { teamId, userId, isPrimary },
      requestId: auditContext.requestId,
      traceId: auditContext.traceId,
    });
    await client.query('COMMIT');
    return toTeamMember(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function listMembers({ teamId, limit, offset }) {
  const count = await pool.query(
    'SELECT COUNT(*)::int AS total FROM team_members WHERE team_id = $1 AND left_at IS NULL',
    [teamId],
  );
  const result = await pool.query(
    `SELECT tm.user_id, u.full_name, u.email, tm.joined_at, tm.is_primary
     FROM team_members tm
     JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = $1 AND tm.left_at IS NULL
     ORDER BY tm.joined_at DESC
     LIMIT $2 OFFSET $3`,
    [teamId, limit, offset],
  );
  return { rows: result.rows.map(toTeamMemberUser), totalElements: count.rows[0].total };
}

async function listActiveMemberIds(teamId, organizationId) {
  const result = await pool.query(
    `SELECT tm.user_id
       FROM team_members tm
       JOIN teams t ON t.id = tm.team_id
       JOIN users u ON u.id = tm.user_id
      WHERE tm.team_id = $1 AND t.organization_id = $2
        AND tm.left_at IS NULL AND u.status = 'ACTIVE'
      ORDER BY tm.user_id`,
    [teamId, organizationId],
  );
  return result.rows.map((row) => row.user_id);
}

async function removeMember(teamId, userId, organizationId, auditContext) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM teams WHERE id = $1 AND organization_id = $2 FOR UPDATE', [
      teamId,
      organizationId,
    ]);
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const membership = await client.query(
      `SELECT is_primary
       FROM team_members
       WHERE team_id = $1 AND user_id = $2 AND left_at IS NULL
       FOR UPDATE`,
      [teamId, userId],
    );
    if (membership.rowCount === 0) {
      await client.query('COMMIT');
      return false;
    }
    const wasPrimary = membership.rows[0].is_primary;
    await client.query(
      `UPDATE team_members
       SET left_at = now(), is_primary = FALSE
       WHERE team_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [teamId, userId],
    );
    if (wasPrimary) {
      await client.query(
        `UPDATE team_members
         SET is_primary = TRUE
         WHERE id = (
           SELECT tm.id
           FROM team_members tm
           JOIN teams t ON t.id = tm.team_id
           WHERE tm.user_id = $1
             AND tm.left_at IS NULL
             AND t.status = 'ACTIVE'
           ORDER BY tm.joined_at, tm.team_id
           LIMIT 1
         )`,
        [userId],
      );
    }
    await enqueueAuditEvent(client, {
      organizationId,
      actorId: auditContext.actorId,
      resourceType: 'TEAM',
      resourceId: teamId,
      eventType: 'TeamMemberRemoved',
      metadata: { teamId, userId, wasPrimary },
      requestId: auditContext.requestId,
      traceId: auditContext.traceId,
    });
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  insertTeam,
  findTeamByIdInOrg,
  findAssignmentTargets,
  listTeams,
  updateTeam,
  archiveTeam,
  findUserByIdInOrg,
  isTeamMember,
  listActiveMemberIds,
  addMember,
  listMembers,
  removeMember,
  isUniqueViolation,
};
