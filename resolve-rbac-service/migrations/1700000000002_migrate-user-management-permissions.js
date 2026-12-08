const LEGACY_PERMISSION = 'USER_MANAGE';
const CANONICAL_PERMISSIONS = [
  ['USER_CREATE', 'Create and invite organization users.'],
  ['USER_UPDATE', 'Update organization user profiles.'],
  ['USER_ARCHIVE', 'Deactivate or archive organization users.'],
];

exports.up = async (pgm) => {
  const { rows: legacyRoles } = await pgm.db.query(
    `SELECT DISTINCT role_permissions.role_id
     FROM role_permissions
     JOIN permissions AS legacy_permission
       ON legacy_permission.id = role_permissions.permission_id
     WHERE legacy_permission.code = $1`,
    [LEGACY_PERMISSION],
  );

  for (const [code, description] of CANONICAL_PERMISSIONS) {
    await pgm.db.query(
      `INSERT INTO permissions (code, description)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description`,
      [code, description],
    );
  }

  for (const { role_id: roleId } of legacyRoles) {
    for (const [code] of CANONICAL_PERMISSIONS) {
      await pgm.db.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, id FROM permissions WHERE code = $2
         ON CONFLICT DO NOTHING`,
        [roleId, code],
      );
    }
  }

  await pgm.db.query(
    `DELETE FROM role_permissions
     WHERE permission_id = (SELECT id FROM permissions WHERE code = $1)`,
    [LEGACY_PERMISSION],
  );
  await pgm.db.query('DELETE FROM permissions WHERE code = $1', [LEGACY_PERMISSION]);
};

exports.down = async (pgm) => {
  const canonicalCodes = CANONICAL_PERMISSIONS.map(([code]) => code);
  const { rows: migratedRoles } = await pgm.db.query(
    `SELECT DISTINCT role_permissions.role_id
     FROM role_permissions
     JOIN permissions
       ON permissions.id = role_permissions.permission_id
     WHERE permissions.code = ANY($1::text[])`,
    [canonicalCodes],
  );

  const {
    rows: [legacyPermission],
  } = await pgm.db.query(
    `INSERT INTO permissions (code, description)
     VALUES ($1, 'Create and manage organization users.')
     ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description
     RETURNING id`,
    [LEGACY_PERMISSION],
  );
  for (const { role_id: roleId } of migratedRoles) {
    await pgm.db.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [roleId, legacyPermission.id],
    );
  }

  await pgm.db.query(
    `DELETE FROM role_permissions
     WHERE permission_id IN (
       SELECT id FROM permissions WHERE code = ANY($1::text[])
     )`,
    [canonicalCodes],
  );
  await pgm.db.query('DELETE FROM permissions WHERE code = ANY($1::text[])', [canonicalCodes]);
};
