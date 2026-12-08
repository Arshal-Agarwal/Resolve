exports.up = async (pgm) => {
  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT r.id, p.id
       FROM roles r
       CROSS JOIN permissions p
      WHERE r.organization_id IS NULL
        AND r.is_system_role = TRUE
        AND r.name IN ('ORG_ADMIN', 'CASE_MANAGER')
        AND p.code IN ('CASE_BLOCK', 'CASE_REOPEN')
     ON CONFLICT DO NOTHING`,
  );
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `DELETE FROM role_permissions rp
      USING roles r, permissions p
      WHERE rp.role_id = r.id AND rp.permission_id = p.id
        AND r.organization_id IS NULL
        AND r.is_system_role = TRUE
        AND r.name IN ('ORG_ADMIN', 'CASE_MANAGER')
        AND p.code IN ('CASE_BLOCK', 'CASE_REOPEN')`,
  );
};
