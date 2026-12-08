const {
  FRONTEND_PERMISSION_MAP,
  PERMISSION_DEFINITIONS,
  ROLE_DEFINITIONS,
} = require('../../migrations/1700000000005_align-frontend-permissions-and-roles');

describe('RBAC seed migrations (Tasks 6 and 7)', () => {
  let pool;

  beforeAll(() => {
    pool = require('../../src/db/pool').getPool();
  });

  afterAll(async () => {
    await require('../../src/db/pool').closePool();
  });

  test('seeds every canonical frontend and backend permission', async () => {
    const { rows } = await pool.query('SELECT code FROM permissions ORDER BY code');
    expect(rows.map((row) => row.code)).toEqual(
      PERMISSION_DEFINITIONS.map(([code]) => code).sort(),
    );
    expect(new Set(FRONTEND_PERMISSION_MAP.map(([, code]) => code)).size).toBe(33);
  });

  test('seeds all nine prototype roles with their exact permission mappings', async () => {
    const { rows: roles } = await pool.query(
      `SELECT name, is_system_role, data_scopes
         FROM roles
        WHERE organization_id IS NULL
        ORDER BY name`,
    );
    expect(roles.map((role) => role.name)).toEqual(
      ROLE_DEFINITIONS.map((role) => role.name).sort(),
    );
    expect(roles.every((role) => role.is_system_role)).toBe(true);

    for (const roleDefinition of ROLE_DEFINITIONS) {
      const role = roles.find((item) => item.name === roleDefinition.name);
      expect(role.data_scopes).toEqual(roleDefinition.dataScopes);
      const { rows } = await pool.query(
        `SELECT permission.code
           FROM role_permissions role_permission
           JOIN roles role ON role.id = role_permission.role_id
           JOIN permissions permission ON permission.id = role_permission.permission_id
          WHERE role.organization_id IS NULL AND role.name = $1
          ORDER BY permission.code`,
        [roleDefinition.name],
      );
      expect(rows.map((row) => row.code)).toEqual([...roleDefinition.permissionCodes].sort());
    }

    expect(ROLE_DEFINITIONS.map(({ frontendRoleId, name }) => [frontendRoleId, name])).toEqual([
      ['role-platform-admin', 'PLATFORM_ADMIN'],
      ['role-org-admin', 'ORG_ADMIN'],
      ['role-security-analyst', 'SECURITY_ANALYST'],
      ['role-case-manager', 'CASE_MANAGER'],
      ['role-workflow-manager', 'WORKFLOW_MANAGER'],
      ['role-approval-manager', 'APPROVAL_MANAGER'],
      ['role-compliance-analyst', 'COMPLIANCE_ANALYST'],
      ['role-auditor', 'AUDITOR'],
      ['role-standard-user', 'STANDARD_USER'],
    ]);
  });
});
