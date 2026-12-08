exports.up = async (pgm) => {
  await pgm.db.query('ALTER TABLE user_roles ADD COLUMN is_primary BOOLEAN NOT NULL DEFAULT FALSE');
  await pgm.db.query(
    `WITH ranked_roles AS (
       SELECT user_id, organization_id, role_id,
              ROW_NUMBER() OVER (
                PARTITION BY user_id, organization_id
                ORDER BY assigned_at ASC, role_id
              ) AS role_rank
       FROM user_roles
     )
     UPDATE user_roles AS assignment
     SET is_primary = TRUE
     FROM ranked_roles AS ranked
     WHERE assignment.user_id = ranked.user_id
       AND assignment.organization_id = ranked.organization_id
       AND assignment.role_id = ranked.role_id
       AND ranked.role_rank = 1`,
  );
  await pgm.db.query(
    `CREATE UNIQUE INDEX uq_user_roles_one_primary
     ON user_roles (organization_id, user_id)
     WHERE is_primary`,
  );
  await pgm.db.query(
    `CREATE TABLE audit_outbox (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       organization_id UUID NOT NULL,
       topic VARCHAR(255) NOT NULL,
       aggregate_type VARCHAR(50) NOT NULL,
       aggregate_id UUID NOT NULL,
       event_type VARCHAR(100) NOT NULL,
       payload JSONB NOT NULL,
       status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
         CHECK (status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED')),
       retry_count INTEGER NOT NULL DEFAULT 0,
       available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
       claimed_at TIMESTAMPTZ,
       created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
       published_at TIMESTAMPTZ,
       last_error TEXT
     )`,
  );
  await pgm.db.query(
    'CREATE INDEX idx_rbac_audit_outbox_pending ON audit_outbox (status, available_at, created_at)',
  );
};

exports.down = async (pgm) => {
  await pgm.db.query('DROP TABLE audit_outbox');
  await pgm.db.query('DROP INDEX uq_user_roles_one_primary');
  await pgm.db.query('ALTER TABLE user_roles DROP COLUMN is_primary');
};
