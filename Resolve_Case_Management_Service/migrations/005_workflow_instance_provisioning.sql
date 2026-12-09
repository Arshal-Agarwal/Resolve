CREATE TABLE case_workflow_instance_provisioning (
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    workflow_id UUID NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    requested_by UUID NOT NULL,
    approval_reasons JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(approval_reasons) = 'object'),
    request_id VARCHAR(128),
    trace_id VARCHAR(128),
    state VARCHAR(16) NOT NULL DEFAULT 'PENDING'
        CHECK (state IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at TIMESTAMPTZ,
    workflow_instance_id UUID,
    response_body JSONB,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    PRIMARY KEY (tenant_id, case_id),
    FOREIGN KEY (tenant_id, case_id)
        REFERENCES cases (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX case_workflow_instance_provisioning_pending_idx
    ON case_workflow_instance_provisioning (available_at, created_at)
    WHERE state IN ('PENDING', 'PROCESSING');
