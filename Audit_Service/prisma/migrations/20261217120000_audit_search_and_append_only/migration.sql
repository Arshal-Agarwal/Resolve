ALTER TABLE "audit_logs"
    ADD COLUMN "case_id" UUID,
    ADD COLUMN "details_text" TEXT NOT NULL DEFAULT '';

UPDATE "audit_logs"
   SET "case_id" = CASE
         WHEN "resource_type" = 'CASE' THEN "resource_id"
         WHEN "payload" #>> '{metadata,association,resourceType}' = 'case'
           THEN ("payload" #>> '{metadata,association,resourceId}')::UUID
         WHEN "payload" #>> '{metadata,caseId}' IS NOT NULL
           THEN ("payload" #>> '{metadata,caseId}')::UUID
         ELSE NULL
       END,
       "details_text" = COALESCE("payload" -> 'metadata', '{}'::jsonb)::TEXT;

CREATE INDEX "audit_logs_tenant_case_timestamp_idx"
    ON "audit_logs"("tenant_id", "case_id", "timestamp");

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "audit_logs_append_only"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
