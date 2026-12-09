ALTER TABLE case_command_idempotency
    ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    ADD COLUMN available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN claimed_at TIMESTAMPTZ,
    ADD COLUMN last_error TEXT;

CREATE INDEX case_command_workflow_reconciliation_idx
    ON case_command_idempotency (available_at, created_at)
    WHERE command_type = 'WORKFLOW_STAGE_ADVANCE' AND state = 'PENDING';
