ALTER TABLE workflow_event_outbox
    ADD COLUMN claimed_at TIMESTAMPTZ;
