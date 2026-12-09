ALTER TABLE documents
    DROP CONSTRAINT IF EXISTS documents_scan_status_check;

ALTER TABLE documents
    ADD CONSTRAINT documents_scan_status_check
        CHECK (scan_status IN ('PENDING', 'SCANNING', 'CLEAN', 'INFECTED', 'FAILED'));

ALTER TABLE document_versions
    ADD COLUMN IF NOT EXISTS scan_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS scan_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS scan_started_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scan_completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scan_next_attempt_at TIMESTAMPTZ DEFAULT now(),
    ADD COLUMN IF NOT EXISTS scan_result JSONB,
    ADD COLUMN IF NOT EXISTS scan_error TEXT;

ALTER TABLE document_versions
    ADD CONSTRAINT document_versions_scan_status_check
        CHECK (scan_status IN ('PENDING', 'SCANNING', 'CLEAN', 'INFECTED', 'FAILED')),
    ADD CONSTRAINT document_versions_scan_attempts_check
        CHECK (scan_attempts >= 0);

UPDATE document_versions AS version
   SET scan_status = document.scan_status,
       scan_completed_at = CASE
           WHEN document.scan_status IN ('CLEAN', 'INFECTED', 'FAILED') THEN document.created_at
           ELSE NULL
       END
  FROM documents AS document
 WHERE document.id = version.document_id
   AND version.version_number = document.current_version;

CREATE INDEX document_versions_scan_queue_idx
    ON document_versions (scan_status, scan_next_attempt_at, created_at);
