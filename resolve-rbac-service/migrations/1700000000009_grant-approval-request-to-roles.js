exports.up = async (pgm) => {
  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT role.id, permission.id
       FROM roles role
       JOIN permissions permission ON permission.code = 'APPROVAL_REQUEST'
      WHERE role.organization_id IS NULL
        AND role.name = ANY($1::text[])
     ON CONFLICT DO NOTHING`,
    [['SECURITY_ANALYST', 'CASE_MANAGER']],
  );
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `DELETE FROM role_permissions
      WHERE permission_id = (SELECT id FROM permissions WHERE code = 'APPROVAL_REQUEST')
        AND role_id IN (
          SELECT id
            FROM roles
           WHERE organization_id IS NULL
             AND name = ANY($1::text[])
        )`,
    [['SECURITY_ANALYST', 'CASE_MANAGER']],
  );
};
