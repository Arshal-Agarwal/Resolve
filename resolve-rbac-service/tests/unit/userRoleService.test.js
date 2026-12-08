jest.mock('../../src/db/pool', () => ({ getPool: jest.fn() }));
jest.mock('../../src/cache/permissionCache', () => ({ invalidate: jest.fn() }));

const { getPool } = require('../../src/db/pool');
const permissionCache = require('../../src/cache/permissionCache');
const userRoleService = require('../../src/services/userRoleService');

const organizationId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const roleId = '33333333-3333-4333-8333-333333333333';
const actorId = '44444444-4444-4444-8444-444444444444';

function createDbClient(queryHandler) {
  const client = {
    query: jest.fn(queryHandler),
    release: jest.fn(),
  };
  getPool.mockReturnValue({
    connect: jest.fn().mockResolvedValue(client),
    query: jest.fn(),
  });
  return client;
}

describe('RBAC user role assignments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('makes the first role primary and writes its audit event in the same transaction', async () => {
    const client = createDbClient(async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM roles')) return { rowCount: 1, rows: [{}] };
      if (sql.includes('SELECT 1 FROM user_roles')) return { rowCount: 0, rows: [] };
      if (sql.includes('is_primary = TRUE FOR UPDATE')) return { rowCount: 0, rows: [] };
      if (sql.includes('INSERT INTO user_roles')) {
        return {
          rowCount: 1,
          rows: [{
            user_id: userId,
            organization_id: organizationId,
            role_id: roleId,
            assigned_by: actorId,
            assigned_at: new Date('2026-02-01T00:00:00.000Z'),
            is_primary: true,
          }],
        };
      }
      if (sql.includes('INSERT INTO audit_outbox')) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    const assignment = await userRoleService.assignRole(
      organizationId,
      userId,
      roleId,
      actorId,
      false,
    );

    expect(assignment.isPrimary).toBe(true);
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_roles'),
      [userId, organizationId, roleId, actorId, true],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_outbox'),
      expect.arrayContaining([organizationId, 'resolve.user.roleassigned', userId, 'UserRoleAssigned']),
    );
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(permissionCache.invalidate).toHaveBeenCalledWith(organizationId, userId);
  });

  test('promotes an explicitly selected role and demotes the previous primary', async () => {
    const client = createDbClient(async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM roles')) return { rowCount: 1, rows: [{}] };
      if (sql.includes('SELECT 1 FROM user_roles')) return { rowCount: 0, rows: [] };
      if (sql.includes('is_primary = TRUE FOR UPDATE')) {
        return { rowCount: 1, rows: [{ role_id: '66666666-6666-4666-8666-666666666666' }] };
      }
      if (sql.includes('UPDATE user_roles SET is_primary = FALSE')) return { rowCount: 1, rows: [] };
      if (sql.includes('INSERT INTO user_roles')) {
        return {
          rowCount: 1,
          rows: [{
            user_id: userId,
            organization_id: organizationId,
            role_id: roleId,
            assigned_by: actorId,
            assigned_at: new Date('2026-02-01T00:00:00.000Z'),
            is_primary: true,
          }],
        };
      }
      if (sql.includes('INSERT INTO audit_outbox')) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    await userRoleService.assignRole(organizationId, userId, roleId, actorId, true);

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE user_roles SET is_primary = FALSE'),
      [userId, organizationId],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_roles'),
      [userId, organizationId, roleId, actorId, true],
    );
  });

  test('promotes the next assigned role when revoking the primary assignment', async () => {
    const promotedRoleId = '55555555-5555-4555-8555-555555555555';
    const client = createDbClient(async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM roles')) {
        return {
          rowCount: 1,
          rows: [{ name: 'CUSTOM_ROLE', organization_id: organizationId, is_system_role: false }],
        };
      }
      if (sql.includes('DELETE FROM user_roles')) return { rowCount: 1, rows: [{ is_primary: true }] };
      if (sql.includes('UPDATE user_roles')) return { rowCount: 1, rows: [{ role_id: promotedRoleId }] };
      if (sql.includes('INSERT INTO audit_outbox')) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    await userRoleService.revokeRole(organizationId, userId, roleId, actorId);

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE user_roles'),
      [userId, organizationId],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_outbox'),
      expect.arrayContaining([organizationId, 'resolve.user.rolerevoked', userId, 'UserRoleRevoked']),
    );
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(permissionCache.invalidate).toHaveBeenCalledWith(organizationId, userId);
  });

  test('rolls back an attempt to revoke the last ORG_ADMIN assignment', async () => {
    const client = createDbClient(async (sql) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
      if (sql.includes('FROM roles')) {
        return {
          rowCount: 1,
          rows: [{ name: 'ORG_ADMIN', organization_id: null, is_system_role: true }],
        };
      }
      if (sql.includes('DELETE FROM user_roles')) return { rowCount: 1, rows: [{ is_primary: true }] };
      if (sql.includes('COUNT(DISTINCT ur.user_id)')) return { rowCount: 1, rows: [{ count: 0 }] };
      throw new Error(`Unexpected SQL: ${sql}`);
    });

    await expect(
      userRoleService.revokeRole(organizationId, userId, roleId, actorId),
    ).rejects.toMatchObject({ statusCode: 409, code: 'AUTHZ_LAST_ORG_ADMIN' });

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(permissionCache.invalidate).not.toHaveBeenCalled();
  });
});
