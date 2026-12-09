CREATE TABLE IF NOT EXISTS workflows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'active', 'archived')),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    active_version INTEGER CHECK (active_version IS NULL OR active_version > 0),
    created_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CHECK ((status = 'draft' AND active_version IS NULL) OR
        (status = 'active' AND active_version IS NOT NULL) OR status = 'archived'),
    CHECK ((status = 'archived') = (archived_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS workflows_tenant_status_updated_idx
    ON workflows (tenant_id, status, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS workflow_stages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workflow_id, id),
    UNIQUE (workflow_id, sort_order)
);

CREATE INDEX IF NOT EXISTS workflow_stages_workflow_order_idx
    ON workflow_stages (workflow_id, sort_order, id);

CREATE TABLE IF NOT EXISTS workflow_nodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stage_id UUID NOT NULL REFERENCES workflow_stages(id) ON DELETE CASCADE,
    parent_id UUID,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('task', 'approval')),
    title VARCHAR(255) NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
    sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stage_id, id),
    UNIQUE (stage_id, sort_order),
    FOREIGN KEY (stage_id, parent_id)
        REFERENCES workflow_nodes(stage_id, id) ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX IF NOT EXISTS workflow_nodes_stage_order_idx
    ON workflow_nodes (stage_id, sort_order, id);

CREATE TABLE IF NOT EXISTS workflow_versions (
    workflow_id UUID NOT NULL,
    tenant_id UUID NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    definition JSONB NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (workflow_id, version),
    FOREIGN KEY (tenant_id, workflow_id)
        REFERENCES workflows(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS workflow_versions_tenant_created_idx
    ON workflow_versions (tenant_id, workflow_id, version DESC);

CREATE OR REPLACE FUNCTION prevent_workflow_version_mutation()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'workflow versions are immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS workflow_versions_immutable ON workflow_versions;
CREATE TRIGGER workflow_versions_immutable
    BEFORE UPDATE OR DELETE ON workflow_versions
    FOR EACH ROW EXECUTE FUNCTION prevent_workflow_version_mutation();
