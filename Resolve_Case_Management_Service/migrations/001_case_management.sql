CREATE SEQUENCE IF NOT EXISTS case_reference_sequence AS BIGINT START WITH 1;

CREATE TABLE IF NOT EXISTS cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_ref VARCHAR(32) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    priority VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    lifecycle_state VARCHAR(24) NOT NULL DEFAULT 'OPEN'
        CHECK (lifecycle_state IN (
            'OPEN', 'ASSIGNED', 'INVESTIGATION', 'REVIEW',
            'APPROVED', 'REJECTED', 'RESOLVED', 'REOPENED'
        )),
    blocked_at TIMESTAMPTZ,
    block_reason TEXT,
    created_by UUID NOT NULL,
    owner_user_id UUID,
    assigned_user_ids UUID[] NOT NULL DEFAULT '{}',
    assigned_team_ids UUID[] NOT NULL DEFAULT '{}',
    assigned_role_ids TEXT[] NOT NULL DEFAULT '{}',
    related_user_ids UUID[] NOT NULL DEFAULT '{}',
    related_role_ids TEXT[] NOT NULL DEFAULT '{}',
    workflow_id UUID,
    archived_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (blocked_at IS NULL OR (block_reason IS NOT NULL AND btrim(block_reason) <> ''))
);

CREATE INDEX IF NOT EXISTS cases_tenant_created_idx
    ON cases (tenant_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS cases_tenant_updated_idx
    ON cases (tenant_id, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS cases_tenant_priority_idx
    ON cases (tenant_id, priority, created_at DESC);
CREATE INDEX IF NOT EXISTS cases_assigned_users_gin_idx
    ON cases USING GIN (assigned_user_ids);
CREATE INDEX IF NOT EXISTS cases_assigned_teams_gin_idx
    ON cases USING GIN (assigned_team_ids);

CREATE TABLE IF NOT EXISTS case_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
    actor_id UUID NOT NULL,
    event_type VARCHAR(32) NOT NULL
        CHECK (event_type IN ('CASE_CREATED', 'CASE_UPDATED', 'CASE_ARCHIVED')),
    changed_fields TEXT[] NOT NULL DEFAULT '{}',
    before_snapshot JSONB,
    after_snapshot JSONB,
    request_id VARCHAR(128),
    trace_id VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS case_history_tenant_case_created_idx
    ON case_history (tenant_id, case_id, created_at DESC, id);

CREATE TABLE IF NOT EXISTS case_idempotency_keys (
    tenant_id UUID NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    case_id UUID NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
    status_code SMALLINT NOT NULL,
    response_body JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, idempotency_key)
);
