CREATE TABLE workflow_instance_idempotency (
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    workflow_instance_id UUID NOT NULL,
    response_body JSONB NOT NULL CHECK (jsonb_typeof(response_body) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, case_id, idempotency_key),
    FOREIGN KEY (tenant_id, case_id, workflow_instance_id)
        REFERENCES workflow_instances (tenant_id, case_id, id) ON DELETE RESTRICT
);
