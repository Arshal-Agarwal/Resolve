const {
  ROLE_DEFINITIONS,
} = require('./1700000000005_align-frontend-permissions-and-roles');

const ALLOWED_DATA_SCOPES = ['platform', 'organization', 'team', 'assigned', 'related', 'self'];

exports.up = async (pgm) => {
  await pgm.db.query(
    `ALTER TABLE roles
       ADD COLUMN data_scopes text[] NOT NULL DEFAULT ARRAY['related']::text[]`,
  );
  await pgm.db.query(
    `ALTER TABLE roles
       ADD CONSTRAINT roles_data_scopes_valid
       CHECK (
         cardinality(data_scopes) > 0
         AND data_scopes <@ ARRAY[${ALLOWED_DATA_SCOPES.map((scope) => `'${scope}'`).join(', ')}]::text[]
         AND (
           NOT ('platform' = ANY(data_scopes))
           OR (organization_id IS NULL AND is_system_role = TRUE AND name = 'PLATFORM_ADMIN')
         )
       )`,
  );

  for (const role of ROLE_DEFINITIONS) {
    const { rowCount } = await pgm.db.query(
      `UPDATE roles SET data_scopes = $1::text[]
        WHERE organization_id IS NULL AND name = $2 AND is_system_role = TRUE`,
      [role.dataScopes, role.name],
    );
    if (rowCount !== 1) {
      throw new Error(`Expected exactly one seeded system role named ${role.name}.`);
    }
  }
};

exports.down = async (pgm) => {
  await pgm.db.query('ALTER TABLE roles DROP CONSTRAINT roles_data_scopes_valid');
  await pgm.db.query('ALTER TABLE roles DROP COLUMN data_scopes');
};
