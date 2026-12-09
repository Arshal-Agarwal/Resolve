ALTER TABLE workflow_versions
    ADD CONSTRAINT workflow_versions_tenant_version_unique
    UNIQUE (tenant_id, workflow_id, version);

CREATE TABLE workflow_instances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    workflow_id UUID NOT NULL,
    workflow_version INTEGER NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed', 'cancelled')),
    current_stage_id UUID NOT NULL,
    created_by UUID NOT NULL,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, case_id),
    UNIQUE (tenant_id, case_id, id),
    UNIQUE (tenant_id, case_id, id, workflow_id, workflow_version),
    FOREIGN KEY (tenant_id, workflow_id, workflow_version)
        REFERENCES workflow_versions(tenant_id, workflow_id, version) ON DELETE RESTRICT,
    CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
    CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);

CREATE INDEX workflow_instances_tenant_workflow_idx
    ON workflow_instances (tenant_id, workflow_id, workflow_version);

CREATE TABLE runtime_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    workflow_instance_id UUID,
    workflow_id UUID,
    workflow_version INTEGER,
    stage_id UUID,
    template_node_id UUID,
    template_snapshot JSONB CHECK (
        template_snapshot IS NULL OR jsonb_typeof(template_snapshot) = 'object'
    ),
    assignment_rule JSONB CHECK (
        assignment_rule IS NULL OR jsonb_typeof(assignment_rule) = 'object'
    ),
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
    priority VARCHAR(16) NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high')),
    assignee_user_id UUID,
    assignee_team_id UUID,
    due_at TIMESTAMPTZ,
    required_for_stage BOOLEAN NOT NULL DEFAULT false,
    created_by UUID NOT NULL,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, case_id, id),
    FOREIGN KEY (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version)
        REFERENCES workflow_instances(tenant_id, case_id, id, workflow_id, workflow_version)
        ON DELETE RESTRICT,
    FOREIGN KEY (tenant_id, workflow_id, workflow_version)
        REFERENCES workflow_versions(tenant_id, workflow_id, version) ON DELETE RESTRICT,
    CHECK ((workflow_instance_id IS NULL AND workflow_id IS NULL AND
            workflow_version IS NULL AND stage_id IS NULL) OR
           (workflow_instance_id IS NOT NULL AND workflow_id IS NOT NULL AND
            workflow_version IS NOT NULL AND stage_id IS NOT NULL)),
    CHECK ((template_node_id IS NULL) = (template_snapshot IS NULL)),
    CHECK (template_node_id IS NULL OR workflow_instance_id IS NOT NULL),
    CHECK (assignee_user_id IS NULL OR assignee_team_id IS NULL),
    CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
    CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);

CREATE INDEX runtime_tasks_tenant_case_created_idx
    ON runtime_tasks (tenant_id, case_id, created_at DESC, id);
CREATE INDEX runtime_tasks_instance_stage_status_idx
    ON runtime_tasks (tenant_id, workflow_instance_id, stage_id, status);
CREATE INDEX runtime_tasks_tenant_assignee_user_idx
    ON runtime_tasks (tenant_id, assignee_user_id, status);
CREATE INDEX runtime_tasks_tenant_assignee_team_idx
    ON runtime_tasks (tenant_id, assignee_team_id, status);

CREATE TABLE task_dependencies (
    tenant_id UUID NOT NULL,
    case_id UUID NOT NULL,
    task_id UUID NOT NULL,
    depends_on_task_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (task_id, depends_on_task_id),
    CHECK (task_id <> depends_on_task_id),
    FOREIGN KEY (tenant_id, case_id, task_id)
        REFERENCES runtime_tasks(tenant_id, case_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (tenant_id, case_id, depends_on_task_id)
        REFERENCES runtime_tasks(tenant_id, case_id, id) ON DELETE RESTRICT
);

CREATE INDEX task_dependencies_prerequisite_idx
    ON task_dependencies (tenant_id, case_id, depends_on_task_id);

CREATE OR REPLACE FUNCTION prevent_workflow_instance_repin()
RETURNS trigger AS $$
BEGIN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
       NEW.case_id IS DISTINCT FROM OLD.case_id OR
       NEW.workflow_id IS DISTINCT FROM OLD.workflow_id OR
       NEW.workflow_version IS DISTINCT FROM OLD.workflow_version THEN
        RAISE EXCEPTION 'workflow instance definition and case links are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER workflow_instances_pinned_definition
    BEFORE UPDATE ON workflow_instances
    FOR EACH ROW EXECUTE FUNCTION prevent_workflow_instance_repin();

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
       NEW.assignment_rule IS DISTINCT FROM OLD.assignment_rule THEN
        RAISE EXCEPTION 'runtime task origin snapshots are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER runtime_tasks_pinned_template
    BEFORE UPDATE ON runtime_tasks
    FOR EACH ROW EXECUTE FUNCTION prevent_runtime_task_retemplate();
