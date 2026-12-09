ALTER TABLE runtime_approvals
    ALTER COLUMN template_node_id DROP NOT NULL,
    ADD COLUMN request_reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN expires_at TIMESTAMPTZ,
    ADD COLUMN expired_at TIMESTAMPTZ,
    ADD COLUMN decision_idempotency_key VARCHAR(255),
    ADD COLUMN decision_fingerprint CHAR(64);

DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT conname, pg_get_constraintdef(oid) AS definition
          FROM pg_constraint
         WHERE conrelid = 'runtime_approvals'::regclass
           AND contype = 'c'
    LOOP
        IF constraint_row.definition LIKE '%status%' OR
           constraint_row.definition LIKE '%decided_by%' THEN
            EXECUTE format(
                'ALTER TABLE runtime_approvals DROP CONSTRAINT %I',
                constraint_row.conname
            );
        END IF;
    END LOOP;
END;
$$;

ALTER TABLE runtime_approvals
    ADD CONSTRAINT runtime_approvals_status_check
        CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    ADD CONSTRAINT runtime_approvals_decision_state_check
        CHECK (
            (status = 'pending' AND decided_by IS NULL AND decided_at IS NULL AND decision_note IS NULL AND expired_at IS NULL) OR
            (status IN ('approved', 'rejected') AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND expired_at IS NULL) OR
            (status = 'expired' AND decided_by IS NULL AND decided_at IS NULL AND decision_note IS NULL AND expired_at IS NOT NULL)
        ),
    ADD CONSTRAINT runtime_approvals_reason_length_check
        CHECK (char_length(request_reason) <= 4000),
    ADD CONSTRAINT runtime_approvals_decision_note_length_check
        CHECK (decision_note IS NULL OR char_length(decision_note) <= 4000),
    ADD CONSTRAINT runtime_approvals_approver_kind_check
        CHECK (approver_type IS NULL OR approver_type IN ('user', 'role')),
    ADD CONSTRAINT runtime_approvals_idempotency_pair_check
        CHECK ((decision_idempotency_key IS NULL) = (decision_fingerprint IS NULL));

CREATE UNIQUE INDEX runtime_approvals_decision_key_unique
    ON runtime_approvals (tenant_id, decision_idempotency_key)
    WHERE decision_idempotency_key IS NOT NULL;

CREATE INDEX runtime_approvals_expiration_idx
    ON runtime_approvals (expires_at)
    WHERE status = 'pending' AND expires_at IS NOT NULL;

CREATE TABLE workflow_event_outbox (
    event_id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    topic VARCHAR(255) NOT NULL,
    aggregate_type VARCHAR(50) NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'published', 'failed')),
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    last_error TEXT
);

CREATE INDEX workflow_event_outbox_pending_idx
    ON workflow_event_outbox (status, available_at, created_at);

CREATE INDEX workflow_event_outbox_aggregate_idx
    ON workflow_event_outbox (tenant_id, aggregate_type, aggregate_id, created_at);

CREATE OR REPLACE FUNCTION prevent_runtime_approval_retemplate()
RETURNS trigger AS $$
BEGIN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
       NEW.case_id IS DISTINCT FROM OLD.case_id OR
       NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id OR
       NEW.workflow_id IS DISTINCT FROM OLD.workflow_id OR
       NEW.workflow_version IS DISTINCT FROM OLD.workflow_version OR
       NEW.stage_id IS DISTINCT FROM OLD.stage_id OR
       NEW.template_node_id IS DISTINCT FROM OLD.template_node_id OR
       NEW.approval_snapshot IS DISTINCT FROM OLD.approval_snapshot OR
       NEW.approver_type IS DISTINCT FROM OLD.approver_type OR
       NEW.approver_id IS DISTINCT FROM OLD.approver_id OR
       NEW.requested_by IS DISTINCT FROM OLD.requested_by OR
       NEW.request_reason IS DISTINCT FROM OLD.request_reason OR
       NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
        RAISE EXCEPTION 'runtime approval request snapshots are immutable';
    END IF;
    IF OLD.status <> 'pending' THEN
        RAISE EXCEPTION 'runtime approval decisions are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
