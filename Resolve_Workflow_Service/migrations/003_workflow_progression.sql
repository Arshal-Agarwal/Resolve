CREATE TABLE runtime_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    workflow_instance_id UUID NOT NULL,
    workflow_id UUID NOT NULL,
    workflow_version INTEGER NOT NULL,
    stage_id UUID NOT NULL,
    template_node_id UUID NOT NULL,
    approval_snapshot JSONB NOT NULL CHECK (jsonb_typeof(approval_snapshot) = 'object'),
    approver_type VARCHAR(16),
    approver_id VARCHAR(100),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    requested_by UUID NOT NULL,
    decided_by UUID,
    decision_note TEXT,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, workflow_instance_id, template_node_id),
    FOREIGN KEY (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version)
        REFERENCES workflow_instances(tenant_id, case_id, id, workflow_id, workflow_version)
        ON DELETE RESTRICT,
    CHECK ((approver_type IS NULL) = (approver_id IS NULL)),
    CHECK (
        (status = 'pending' AND decided_by IS NULL AND decided_at IS NULL) OR
        (status IN ('approved', 'rejected') AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
    )
);

CREATE INDEX runtime_approvals_instance_stage_status_idx
    ON runtime_approvals (tenant_id, workflow_instance_id, stage_id, status);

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
       NEW.requested_by IS DISTINCT FROM OLD.requested_by THEN
        RAISE EXCEPTION 'runtime approval origin snapshots are immutable';
    END IF;
    IF OLD.status <> 'pending' THEN
        RAISE EXCEPTION 'runtime approval decisions are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER runtime_approvals_pinned_template
    BEFORE UPDATE ON runtime_approvals
    FOR EACH ROW EXECUTE FUNCTION prevent_runtime_approval_retemplate();

CREATE OR REPLACE FUNCTION prevent_runtime_task_retemplate()
RETURNS trigger AS $$
BEGIN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
       NEW.case_id IS DISTINCT FROM OLD.case_id OR
       NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id OR
       NEW.workflow_id IS DISTINCT FROM OLD.workflow_id OR
       NEW.workflow_version IS DISTINCT FROM OLD.workflow_version OR
       NEW.stage_id IS DISTINCT FROM OLD.stage_id OR
       NEW.template_node_id IS DISTINCT FROM OLD.template_node_id OR
       NEW.template_snapshot IS DISTINCT FROM OLD.template_snapshot OR
       NEW.assignment_rule IS DISTINCT FROM OLD.assignment_rule OR
       (OLD.workflow_instance_id IS NOT NULL AND
        NEW.required_for_stage IS DISTINCT FROM OLD.required_for_stage) THEN
        RAISE EXCEPTION 'runtime task origin snapshots are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE workflow_stage_advances (
    operation_id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    workflow_instance_id UUID NOT NULL,
    workflow_id UUID NOT NULL,
    workflow_version INTEGER NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    expected_case_version INTEGER NOT NULL CHECK (expected_case_version > 0),
    requested_by UUID NOT NULL,
    conviction_note TEXT NOT NULL
        CHECK (char_length(btrim(conviction_note)) BETWEEN 1 AND 4000),
    state VARCHAR(16) NOT NULL CHECK (state IN ('advanced', 'rejected')),
    response_body JSONB NOT NULL CHECK (jsonb_typeof(response_body) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, case_id, idempotency_key),
    FOREIGN KEY (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version)
        REFERENCES workflow_instances(tenant_id, case_id, id, workflow_id, workflow_version)
        ON DELETE RESTRICT
);

CREATE UNIQUE INDEX workflow_stage_advances_case_version_unique
    ON workflow_stage_advances (tenant_id, case_id, expected_case_version)
    WHERE state = 'advanced';

CREATE INDEX workflow_stage_advances_instance_created_idx
    ON workflow_stage_advances (tenant_id, workflow_instance_id, created_at DESC);
