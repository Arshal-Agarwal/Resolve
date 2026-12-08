const PLATFORM_ONLY_PERMISSIONS = [
  ['ORG_CREATE', 'Create organizations.'],
  ['ORG_LIST', 'List organizations across the platform.'],
  ['ORG_READ_ALL', 'Read organization profiles across the platform.'],
  ['ORG_UPDATE_ALL', 'Update organization profiles across the platform.'],
  ['ORG_SUSPEND', 'Suspend or reactivate organizations.'],
  ['PLATFORM_ADMIN_ASSIGN', 'Assign the Platform Administrator role.'],
];

const TENANT_ADMIN_PERMISSIONS = [
  ['ORG_UPDATE', 'Update the current organization profile.'],
  ['ORG_MEMBERSHIP_MANAGE', 'Manage explicit user access to this organization.'],
];

const ALL_PERMISSIONS = [...PLATFORM_ONLY_PERMISSIONS, ...TENANT_ADMIN_PERMISSIONS];

exports.up = async (pgm) => {
  for (const [code, description] of ALL_PERMISSIONS) {
    await pgm.db.query(
      'INSERT INTO permissions (code, description) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING',
      [code, description],
    );
  }

  const platformOnlyCodes = PLATFORM_ONLY_PERMISSIONS.map(([code]) => code);
  await pgm.db.query(
    `DELETE FROM role_permissions
      WHERE role_id = (SELECT id FROM roles WHERE name = 'ORG_ADMIN' AND organization_id IS NULL)
        AND permission_id IN (SELECT id FROM permissions WHERE code = ANY($1::text[]))`,
    [platformOnlyCodes],
  );

  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT role.id, permission.id
       FROM roles role
       JOIN permissions permission ON permission.code = ANY($1::text[])
      WHERE role.name = 'ORG_ADMIN' AND role.organization_id IS NULL
     ON CONFLICT DO NOTHING`,
    [TENANT_ADMIN_PERMISSIONS.map(([code]) => code)],
  );

  const {
    rows: [platformAdmin],
  } = await pgm.db.query(
    `INSERT INTO roles (organization_id, name, description, is_system_role)
     VALUES (NULL, 'PLATFORM_ADMIN', 'Platform-wide organization and tenant administration.', TRUE)
     ON CONFLICT (name) WHERE organization_id IS NULL
     DO UPDATE SET description = EXCLUDED.description
     RETURNING id`,
  );

  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT $1, id FROM permissions
     ON CONFLICT DO NOTHING`,
    [platformAdmin.id],
  );
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `DELETE FROM roles
      WHERE name = 'PLATFORM_ADMIN' AND organization_id IS NULL AND is_system_role = TRUE`,
  );
  await pgm.db.query(
    `DELETE FROM role_permissions
      WHERE permission_id IN (SELECT id FROM permissions WHERE code = ANY($1::text[]))`,
    [ALL_PERMISSIONS.map(([code]) => code)],
  );
  await pgm.db.query('DELETE FROM permissions WHERE code = ANY($1::text[])', [
    ALL_PERMISSIONS.map(([code]) => code),
  ]);
};
