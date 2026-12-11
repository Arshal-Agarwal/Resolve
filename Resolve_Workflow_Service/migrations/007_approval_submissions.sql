CREATE TABLE runtime_approval_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    approval_id UUID NOT NULL REFERENCES runtime_approvals(id) ON DELETE CASCADE,
    requester_user_id UUID NOT NULL,
    request_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT runtime_approval_submissions_text_length_check
        CHECK (char_length(request_text) BETWEEN 1 AND 4000)
);

CREATE INDEX runtime_approval_submissions_approval_idx
    ON runtime_approval_submissions (tenant_id, approval_id, created_at, id);
