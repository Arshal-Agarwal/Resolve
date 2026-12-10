exports.up = async (pgm) => {
  const { rowCount: updatedRoles } = await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['team', 'assigned']::text[]
      WHERE organization_id IS NULL
        AND name = 'SECURITY_ANALYST'
        AND is_system_role = TRUE`,
  );
  if (updatedRoles !== 1) {
    throw new Error('Expected exactly one seeded SECURITY_ANALYST system role.');
  }

  const { rowCount: removedPermissions } = await pgm.db.query(
    `DELETE FROM role_permissions rp
      USING roles r, permissions p
      WHERE rp.role_id = r.id
        AND rp.permission_id = p.id
        AND r.organization_id IS NULL
        AND r.name = 'SECURITY_ANALYST'
        AND r.is_system_role = TRUE
        AND p.code = 'CASE_UPDATE'`,
  );
  if (removedPermissions > 1) {
    throw new Error('Expected at most one CASE_UPDATE grant on SECURITY_ANALYST.');
  }

  const { rowCount: updatedApprovalRoles } = await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['assigned', 'related']::text[]
      WHERE organization_id IS NULL
        AND name = 'APPROVAL_MANAGER'
        AND is_system_role = TRUE`,
  );
  if (updatedApprovalRoles !== 1) {
    throw new Error('Expected exactly one seeded APPROVAL_MANAGER system role.');
  }
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['organization', 'team', 'assigned']::text[]
      WHERE organization_id IS NULL
        AND name = 'SECURITY_ANALYST'
        AND is_system_role = TRUE`,
  );
  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT r.id, p.id
       FROM roles r
       JOIN permissions p ON p.code = 'CASE_UPDATE'
      WHERE r.organization_id IS NULL
        AND r.name = 'SECURITY_ANALYST'
        AND r.is_system_role = TRUE
     ON CONFLICT DO NOTHING`,
  );
  await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['organization', 'assigned', 'related']::text[]
      WHERE organization_id IS NULL
        AND name = 'APPROVAL_MANAGER'
        AND is_system_role = TRUE`,
  );
};
