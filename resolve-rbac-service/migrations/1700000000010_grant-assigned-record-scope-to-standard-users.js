exports.up = async (pgm) => {
  const { rowCount } = await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['self', 'assigned', 'related']::text[]
      WHERE organization_id IS NULL
        AND name = 'STANDARD_USER'
        AND is_system_role = TRUE`,
  );
  if (rowCount !== 1) {
    throw new Error('Expected exactly one seeded STANDARD_USER system role.');
  }
};

exports.down = async (pgm) => {
  await pgm.db.query(
    `UPDATE roles
        SET data_scopes = ARRAY['self', 'related']::text[]
      WHERE organization_id IS NULL
        AND name = 'STANDARD_USER'
        AND is_system_role = TRUE`,
  );
};
