ALTER TABLE team_members
    DROP CONSTRAINT team_members_pkey,
    ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid();

ALTER TABLE team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX uq_team_members_active_pair
    ON team_members (team_id, user_id)
    WHERE left_at IS NULL;
