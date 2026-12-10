exports.up = (pgm) => {
  pgm.sql(`
    DELETE FROM role_permissions rp
    USING roles r, permissions p
    WHERE rp.role_id = r.id
      AND rp.permission_id = p.id
      AND r.organization_id IS NULL
      AND r.name IN ('PLATFORM_ADMIN', 'WORKFLOW_MANAGER')
      AND p.code IN ('WORKFLOW_CREATE', 'WORKFLOW_UPDATE', 'WORKFLOW_MANAGE');
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT r.id, p.id
    FROM roles r
    CROSS JOIN permissions p
    WHERE r.organization_id IS NULL
      AND r.name IN ('PLATFORM_ADMIN', 'WORKFLOW_MANAGER')
      AND p.code IN ('WORKFLOW_CREATE', 'WORKFLOW_UPDATE', 'WORKFLOW_MANAGE')
    ON CONFLICT DO NOTHING;
  `);
};
