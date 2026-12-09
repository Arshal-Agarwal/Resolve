CREATE TABLE case_event_outbox (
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
    claimed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    last_error TEXT
);

CREATE INDEX case_event_outbox_pending_idx
    ON case_event_outbox (status, available_at, created_at);

CREATE INDEX case_event_outbox_aggregate_idx
    ON case_event_outbox (tenant_id, aggregate_type, aggregate_id, created_at);
