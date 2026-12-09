jest.mock('../../src/db/pool', () => ({ getPool: jest.fn() }));
jest.mock('../../src/services/permissionService', () => ({
  permissionCodeExists: jest.fn(async () => true),
  checkPermission: jest.fn(async () => false),
}));
jest.mock('../../src/cache/permissionCache', () => ({ invalidateMany: jest.fn() }));

const { getPool } = require('../../src/db/pool');
const permissionService = require('../../src/services/permissionService');
const permissionCache = require('../../src/cache/permissionCache');
const roleService = require('../../src/services/roleService');

const organizationId = '11111111-1111-4111-8111-111111111111';
const actorId = '44444444-4444-4444-8444-444444444444';
const roleId = '33333333-3333-4333-8333-333333333333';
const permissionId = '55555555-5555-4555-8555-555555555555';
const userId = '22222222-2222-4222-8222-222222222222';

function createPool({ code, clientQuery }) {
  const client = {
    query: jest.fn(clientQuery),
    release: jest.fn(),
  };
  const pool = {
    connect: jest.fn().mockResolvedValue(client),
    query: jest.fn(async (sql) => {
      if (sql.includes('WHERE id = ANY($1::uuid[])')) {
        return { rows: [{ id: permissionId, code }] };
      }
      if (sql.includes('SELECT p.id, p.code FROM role_permissions')) {
        return { rows: [{ id: permissionId, code }] };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    }),
  };
  getPool.mockReturnValue(pool);
  return { pool, client };
}

describe('RBAC role service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('creates a custom role using frontend permission IDs and returns both IDs and codes', async () => {
    const { client } = createPool({
      code: 'CASE_READ',
      clientQuery: async (sql) => {
        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
        if (sql.includes('SELECT 1 FROM roles')) return { rows: [], rowCount: 0 };
        if (sql.includes('INSERT INTO roles')) {
          return {
            rows: [{
              id: roleId,
              name: 'Regional Reviewer',
              description: null,
              organization_id: organizationId,
              is_system_role: false,
              data_scopes: ['related'],
            }],
          };
        }
        if (sql.includes('INSERT INTO role_permissions')) return { rows: [], rowCount: 1 };
        throw new Error(`Unexpected client query: ${sql}`);
      },
    });

    const role = await roleService.createRole(
      organizationId,
      { name: 'Regional Reviewer', permissionIds: [permissionId] },
      actorId,
    );

    expect(role).toMatchObject({
      id: roleId,
      name: 'Regional Reviewer',
      frontendRoleId: null,
      dataScopes: ['related'],
      permissionIds: [permissionId],
      permissions: ['CASE_READ'],
    });
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO role_permissions'),
      [roleId, 'CASE_READ'],
    );
  });

  test('searches system and tenant roles with bounded pagination and tenant scope', async () => {
    const roleRow = {
      id: roleId,
      name: 'Regional Reviewer',
      description: 'Reviews assigned cases',
      organization_id: organizationId,
      is_system_role: false,
      data_scopes: ['related'],
    };
    const pool = {
      query: jest.fn(async (sql) => {
        if (sql.includes('count(*)::int AS total')) return { rows: [{ total: 3 }] };
        if (sql.includes('FROM roles')) return { rows: [roleRow] };
        if (sql.includes('SELECT p.id, p.code FROM role_permissions')) return { rows: [] };
        throw new Error(`Unexpected pool query: ${sql}`);
      }),
    };
    getPool.mockReturnValue(pool);

    const result = await roleService.searchRoles(organizationId, {
      q: 'review',
      page: 1,
      size: 2,
    });

    expect(result).toMatchObject({
      page: 1,
      size: 2,
      totalElements: 3,
      totalPages: 2,
    });
    expect(result.content).toHaveLength(1);
    expect(pool.query.mock.calls[0][1]).toEqual([organizationId, '%review%']);
    expect(pool.query.mock.calls[1][1]).toEqual([
      organizationId,
      '%review%',
      'review',
      'review%',
      2,
      2,
    ]);
  });

  test("invalidates every assigned user's cache after a permission-ID edit", async () => {
    const { client } = createPool({
      code: 'CASE_UPDATE',
      clientQuery: async (sql) => {
        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
        if (sql.includes('SELECT * FROM roles')) {
          return {
            rows: [{
              id: roleId,
              name: 'Regional Reviewer',
              description: null,
              organization_id: organizationId,
              is_system_role: false,
              data_scopes: ['team', 'related'],
            }],
          };
        }
        if (sql.includes('UPDATE roles SET')) {
          return {
            rows: [{
              id: roleId,
              name: 'Regional Reviewer',
              description: null,
              organization_id: organizationId,
              is_system_role: false,
              data_scopes: ['team'],
            }],
          };
        }
        if (sql.includes('DELETE FROM role_permissions')) return { rows: [], rowCount: 1 };
        if (sql.includes('INSERT INTO role_permissions')) return { rows: [], rowCount: 1 };
        if (sql.includes('SELECT DISTINCT user_id')) return { rows: [{ user_id: userId }] };
        throw new Error(`Unexpected client query: ${sql}`);
      },
    });

    const role = await roleService.updateRole(
      organizationId,
      roleId,
      { permissionIds: [permissionId], dataScopes: ['team'] },
      actorId,
    );

    expect(role.permissions).toEqual(['CASE_UPDATE']);
    expect(role.dataScopes).toEqual(['team']);
    expect(permissionCache.invalidateMany).toHaveBeenCalledWith(organizationId, [userId]);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  test('rejects granting platform-only permissions without platform authorization', async () => {
    createPool({
      code: 'ORG_CREATE',
      clientQuery: async () => {
        throw new Error('Role transaction must not start');
      },
    });

    await expect(
      roleService.createRole(
        organizationId,
        { name: 'Platform Grant', permissionIds: [permissionId] },
        actorId,
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'AUTHZ_FORBIDDEN' });
    expect(permissionService.checkPermission).toHaveBeenCalledWith({
      userId: actorId,
      organizationId,
      permission: 'PLATFORM_ADMIN_ASSIGN',
    });
  });

  test('never grants platform scope to a tenant custom role', async () => {
    createPool({
      code: 'CASE_READ',
      clientQuery: async () => {
        throw new Error('Role transaction must not start');
      },
    });

    await expect(
      roleService.createRole(
        organizationId,
        { name: 'Cross-tenant Role', permissionIds: [permissionId], dataScopes: ['platform'] },
        actorId,
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'AUTHZ_FORBIDDEN' });
  });

  test('resolves assignment role IDs and names only from system or current-tenant roles', async () => {
    const { pool } = createPool({
      code: 'CASE_READ',
      clientQuery: async () => { throw new Error('No transaction expected'); },
    });
    pool.query.mockImplementation(async (sql) => {
      expect(sql).toContain('organization_id IS NULL OR organization_id = $1');
      return {
        rows: [
          { id: roleId, name: 'CASE_MANAGER', organization_id: null, is_system_role: true },
          { id: '66666666-6666-4666-8666-666666666666', name: 'Local Reviewer', organization_id: organizationId, is_system_role: false },
        ],
      };
    });

    await expect(roleService.resolveAssignmentRoleReferences({
      organizationId,
      roleReferences: [roleId, 'Local Reviewer', 'role-from-another-tenant'],
    })).resolves.toEqual([
      { reference: roleId, id: roleId, name: 'CASE_MANAGER', organizationId: null, isSystemRole: true },
      {
        reference: 'Local Reviewer',
        id: '66666666-6666-4666-8666-666666666666',
        name: 'Local Reviewer',
        organizationId,
        isSystemRole: false,
      },
      { reference: 'role-from-another-tenant', id: null },
    ]);
  });
});
