ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS archived_by UUID;

DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT conname, pg_get_constraintdef(oid) AS definition
          FROM pg_constraint
         WHERE conrelid = 'documents'::regclass
           AND contype = 'c'
    LOOP
        IF constraint_row.definition LIKE '%case_id%' OR
           constraint_row.definition LIKE '%comment_id%' THEN
            EXECUTE format('ALTER TABLE documents DROP CONSTRAINT %I', constraint_row.conname);
        END IF;
    END LOOP;
END;
$$;

ALTER TABLE documents
    ADD CONSTRAINT documents_organization_id_id_unique UNIQUE (organization_id, id);

CREATE TABLE document_associations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    document_id UUID NOT NULL,
    resource_type VARCHAR(24) NOT NULL
        CHECK (resource_type IN ('document', 'case', 'case_task', 'workflow_task', 'workflow', 'approval')),
    resource_id UUID NOT NULL,
    target_document_id UUID,
    description VARCHAR(1000),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, document_id, resource_type, resource_id),
    FOREIGN KEY (tenant_id, document_id)
        REFERENCES documents(organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, target_document_id)
        REFERENCES documents(organization_id, id) ON DELETE RESTRICT,
    CHECK (
        (resource_type = 'document' AND target_document_id IS NOT NULL AND
         target_document_id = resource_id AND target_document_id <> document_id) OR
        (resource_type <> 'document' AND target_document_id IS NULL)
    )
);

CREATE INDEX document_associations_resource_idx
    ON document_associations (tenant_id, resource_type, resource_id, document_id);
CREATE INDEX document_associations_document_idx
    ON document_associations (tenant_id, document_id, resource_type, resource_id);
CREATE INDEX documents_active_library_idx
    ON documents (organization_id, created_at DESC, id)
    WHERE archived_at IS NULL;

INSERT INTO document_associations
    (tenant_id, document_id, resource_type, resource_id, created_by, created_at)
SELECT organization_id, id, 'case', case_id, uploaded_by, created_at
  FROM documents
 WHERE case_id IS NOT NULL
ON CONFLICT (tenant_id, document_id, resource_type, resource_id) DO NOTHING;

CREATE TABLE document_idempotency_keys (
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL,
    operation_scope VARCHAR(255) NOT NULL,
    key VARCHAR(255) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    status_code INTEGER NOT NULL,
    response_body JSONB NOT NULL CHECK (jsonb_typeof(response_body) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id, operation_scope, key)
);
