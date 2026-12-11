exports.up = (pgm) => {
  pgm.sql(`
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id
    FROM roles r
    CROSS JOIN permissions p
    WHERE r.organization_id IS NULL
      AND r.name = 'CASE_MANAGER'
      AND p.code = 'TEAM_READ'
    ON CONFLICT DO NOTHING;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DELETE FROM role_permissions rp
    USING roles r, permissions p
    WHERE rp.role_id = r.id
      AND rp.permission_id = p.id
      AND r.organization_id IS NULL
      AND r.name = 'CASE_MANAGER'
      AND p.code = 'TEAM_READ';
  `);
};
