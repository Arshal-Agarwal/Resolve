DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'cases_tenant_id_id_key'
    ) THEN
        ALTER TABLE cases
            ADD CONSTRAINT cases_tenant_id_id_key UNIQUE (tenant_id, id);
    END IF;
END
$$;

ALTER TABLE case_history
    DROP CONSTRAINT IF EXISTS case_history_event_type_check;
ALTER TABLE case_history
    ADD CONSTRAINT case_history_event_type_check
    CHECK (event_type IN (
        'CASE_CREATED', 'CASE_UPDATED', 'CASE_ARCHIVED', 'CASE_ASSIGNED',
        'CASE_STATUS_CHANGED', 'CASE_BLOCKED', 'CASE_UNBLOCKED',
        'COMMENT_ADDED', 'WORKFLOW_STAGE_ADVANCED'
    ));

CREATE TABLE case_assignment_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    actor_id UUID NOT NULL,
    previous_assignments JSONB NOT NULL,
    new_assignments JSONB NOT NULL,
    changed_fields TEXT[] NOT NULL,
    case_version INTEGER NOT NULL,
    request_id VARCHAR(128),
    trace_id VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, case_id)
        REFERENCES cases (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX case_assignment_history_tenant_case_idx
    ON case_assignment_history (tenant_id, case_id, created_at DESC, id);

CREATE TABLE case_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    actor_id UUID NOT NULL,
    event_type VARCHAR(32) NOT NULL
        CHECK (event_type IN ('CASE_STATUS_CHANGED', 'CASE_BLOCKED', 'CASE_UNBLOCKED')),
    from_lifecycle_state VARCHAR(24) NOT NULL,
    to_lifecycle_state VARCHAR(24) NOT NULL,
    from_status VARCHAR(16) NOT NULL
        CHECK (from_status IN ('open', 'in_review', 'blocked', 'resolved')),
    to_status VARCHAR(16) NOT NULL
        CHECK (to_status IN ('open', 'in_review', 'blocked', 'resolved')),
    reason TEXT,
    case_version INTEGER NOT NULL,
    request_id VARCHAR(128),
    trace_id VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, case_id)
        REFERENCES cases (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX case_status_history_tenant_case_idx
    ON case_status_history (tenant_id, case_id, created_at DESC, id);

CREATE TABLE case_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    author_id UUID NOT NULL,
    parent_id UUID,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 10000),
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, case_id, id),
    FOREIGN KEY (tenant_id, case_id)
        REFERENCES cases (tenant_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (tenant_id, case_id, parent_id)
        REFERENCES case_comments (tenant_id, case_id, id) ON DELETE RESTRICT
);
CREATE INDEX case_comments_tenant_case_created_idx
    ON case_comments (tenant_id, case_id, created_at, id);

CREATE TABLE case_command_idempotency (
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    command_type VARCHAR(32) NOT NULL
        CHECK (command_type IN ('LIFECYCLE_COMMAND', 'WORKFLOW_STAGE_ADVANCE')),
    idempotency_key VARCHAR(255) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    operation_id UUID NOT NULL UNIQUE,
    actor_id UUID NOT NULL,
    expected_version INTEGER NOT NULL,
    workflow_id UUID,
    request_body JSONB NOT NULL,
    request_id VARCHAR(128),
    trace_id VARCHAR(128),
    state VARCHAR(16) NOT NULL DEFAULT 'PENDING'
        CHECK (state IN ('PENDING', 'COMPLETED', 'FAILED')),
    response_body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    PRIMARY KEY (tenant_id, case_id, command_type, idempotency_key),
    FOREIGN KEY (tenant_id, case_id)
        REFERENCES cases (tenant_id, id) ON DELETE RESTRICT
);
