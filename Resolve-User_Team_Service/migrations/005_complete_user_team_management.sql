ALTER TABLE teams
    ADD COLUMN description TEXT NOT NULL DEFAULT '',
    ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'INACTIVE'));

ALTER TABLE team_members
    ADD COLUMN is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN left_at TIMESTAMPTZ;

WITH ranked_memberships AS (
    SELECT team_id,
           user_id,
           ROW_NUMBER() OVER (
               PARTITION BY user_id
               ORDER BY joined_at ASC, team_id
           ) AS membership_rank
    FROM team_members
)
UPDATE team_members AS membership
SET is_primary = TRUE
FROM ranked_memberships AS ranked
WHERE membership.team_id = ranked.team_id
  AND membership.user_id = ranked.user_id
  AND ranked.membership_rank = 1;

CREATE UNIQUE INDEX uq_team_members_one_primary_per_user
    ON team_members (user_id)
    WHERE is_primary AND left_at IS NULL;

CREATE INDEX idx_team_members_active_user
    ON team_members (user_id, joined_at DESC)
    WHERE left_at IS NULL;

CREATE INDEX idx_teams_org_status
    ON teams (organization_id, status, created_at DESC);
