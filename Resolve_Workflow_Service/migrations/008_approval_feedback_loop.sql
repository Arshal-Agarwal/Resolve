CREATE TABLE runtime_approval_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    approval_id UUID NOT NULL REFERENCES runtime_approvals(id) ON DELETE CASCADE,
    reviewer_user_id UUID NOT NULL,
    feedback_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT runtime_approval_feedback_text_length_check
        CHECK (char_length(feedback_text) BETWEEN 1 AND 4000)
);

CREATE INDEX runtime_approval_feedback_approval_idx
    ON runtime_approval_feedback (tenant_id, approval_id, created_at, id);

ALTER TABLE runtime_approvals
    DROP CONSTRAINT runtime_approvals_status_check,
    DROP CONSTRAINT runtime_approvals_decision_state_check;

ALTER TABLE runtime_approvals
    ADD CONSTRAINT runtime_approvals_status_check
        CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'changes_requested')),
    ADD CONSTRAINT runtime_approvals_decision_state_check
        CHECK (
            (status = 'pending' AND decided_by IS NULL AND decided_at IS NULL AND decision_note IS NULL AND expired_at IS NULL) OR
            (status = 'changes_requested' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL AND expired_at IS NULL) OR
            (status IN ('approved', 'rejected') AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND expired_at IS NULL) OR
            (status = 'expired' AND decided_by IS NULL AND decided_at IS NULL AND decision_note IS NULL AND expired_at IS NOT NULL)
        );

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
    IF OLD.status <> 'pending' AND
       NOT (OLD.status = 'changes_requested' AND NEW.status IN ('pending', 'expired')) THEN
        RAISE EXCEPTION 'runtime approval decisions are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
