const { randomUUID } = require("node:crypto");
const { pool } = require("../db/pool");
const { HttpError } = require("../errors/HttpError");
const { validateNodeConfig } = require("../workflows/validation");
const { wouldCreateDependencyCycle } = require("./runtime.validation");

function mapTask(row, dependsOnTaskIds = []) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        caseId: row.case_id,
        workflowInstanceId: row.workflow_instance_id,
        workflowId: row.workflow_id,
        workflowVersion: row.workflow_version,
        stageId: row.stage_id,
        templateNodeId: row.template_node_id,
        title: row.title,
        description: row.description,
        status: row.status,
        priority: row.priority,
        assigneeUserId: row.assignee_user_id,
        assigneeTeamId: row.assignee_team_id,
        dueDate: row.due_at,
        requiredForStage: row.required_for_stage,
        dependsOnTaskIds,
        createdBy: row.created_by,
        completedAt: row.completed_at,
        cancelledAt: row.cancelled_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

function mapInstance(row, currentStage, stageGate) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        caseId: row.case_id,
        workflowId: row.workflow_id,
        workflowVersion: row.workflow_version,
        status: row.status,
        currentStage,
        stageGate,
        createdBy: row.created_by,
        completedAt: row.completed_at,
        cancelledAt: row.cancelled_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

async function withTransaction(callback) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await callback(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function lockCaseTasks(db, tenantId, caseId) {
    await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`${tenantId}:${caseId}`]
    );
}

async function loadTask(db, tenantId, taskId, { lock = false } = {}) {
    const result = await db.query(
        `SELECT id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                stage_id, template_node_id, title, description, status, priority,
                assignee_user_id, assignee_team_id, due_at, required_for_stage,
                created_by, completed_at, cancelled_at, created_at, updated_at
           FROM runtime_tasks
          WHERE tenant_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
        [tenantId, taskId]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "TASK_NOT_FOUND", "Task not found");
    }
    return result.rows[0];
}

async function lockTaskForCase(db, tenantId, taskId) {
    const reference = await db.query(
        "SELECT case_id FROM runtime_tasks WHERE tenant_id = $1 AND id = $2",
        [tenantId, taskId]
    );
    if (!reference.rowCount) {
        throw new HttpError(404, "TASK_NOT_FOUND", "Task not found");
    }
    await lockCaseTasks(db, tenantId, reference.rows[0].case_id);
    return loadTask(db, tenantId, taskId, { lock: true });
}

async function dependencyIds(db, taskId) {
    const result = await db.query(
        `SELECT depends_on_task_id
           FROM task_dependencies
          WHERE task_id = $1
          ORDER BY depends_on_task_id`,
        [taskId]
    );
    return result.rows.map((row) => row.depends_on_task_id);
}

async function mapTaskWithDependencies(db, row) {
    return mapTask(row, await dependencyIds(db, row.id));
}

async function resolveDependencies(db, tenantId, caseId, taskId, ids) {
    if (ids.length === 0) {
        return [];
    }
    if (ids.includes(taskId)) {
        throw new HttpError(400, "TASK_DEPENDENCY_CYCLE", "A task cannot depend on itself");
    }
    const result = await db.query(
        `SELECT id, status
           FROM runtime_tasks
          WHERE tenant_id = $1 AND case_id = $2 AND id = ANY($3::uuid[])`,
        [tenantId, caseId, ids]
    );
    if (result.rowCount !== ids.length) {
        throw new HttpError(400, "TASK_DEPENDENCY_INVALID", "Dependencies must belong to the same case");
    }
    if (result.rows.some((row) => row.status === "cancelled")) {
        throw new HttpError(409, "TASK_DEPENDENCY_CANCELLED", "A cancelled task cannot be a dependency");
    }
    return result.rows;
}

async function getInstanceRow(db, tenantId, instanceId, { lock = false } = {}) {
    const result = await db.query(
        `SELECT id, tenant_id, case_id, workflow_id, workflow_version, status,
                current_stage_id, created_by, completed_at, cancelled_at, created_at, updated_at
           FROM workflow_instances
          WHERE tenant_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
        [tenantId, instanceId]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found");
    }
    return result.rows[0];
}

async function loadInstance(db, tenantId, instanceId, { lock = false } = {}) {
    const row = await getInstanceRow(db, tenantId, instanceId, { lock });
    const definitionResult = await db.query(
        `SELECT definition
           FROM workflow_versions
          WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
        [tenantId, row.workflow_id, row.workflow_version]
    );
    if (!definitionResult.rowCount) {
        throw new HttpError(500, "WORKFLOW_VERSION_MISSING", "Pinned workflow version is unavailable");
    }
    const definition = definitionResult.rows[0].definition;
    const currentStage = definition.stages.find((stage) => stage.id === row.current_stage_id);
    if (!currentStage && row.status === "active") {
        throw new HttpError(500, "WORKFLOW_STAGE_MISSING", "Current stage is not present in the pinned workflow version");
    }
    let stageGate = null;
    if (currentStage && row.status === "active") {
        const incomplete = await db.query(
            `SELECT id
               FROM runtime_tasks
              WHERE tenant_id = $1 AND workflow_instance_id = $2
                AND stage_id = $3 AND required_for_stage = true
                AND status <> 'completed'
              ORDER BY created_at, id`,
            [tenantId, instanceId, row.current_stage_id]
        );
        stageGate = {
            stageId: currentStage.id,
            requiredTasksComplete: incomplete.rowCount === 0,
            incompleteRequiredTaskIds: incomplete.rows.map((task) => task.id)
        };
    }
    return mapInstance(row, currentStage ? {
        id: currentStage.id,
        name: currentStage.name,
        order: currentStage.order
    } : null, stageGate);
}

async function createWorkflowInstance({ tenantId, caseId, workflowId, workflowVersion, actorId }) {
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        const workflowResult = await db.query(
            `SELECT status, active_version
               FROM workflows
              WHERE tenant_id = $1 AND id = $2
              FOR SHARE`,
            [tenantId, workflowId]
        );
        if (!workflowResult.rowCount) {
            throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
        }
        const workflow = workflowResult.rows[0];
        if (workflow.status !== "active") {
            throw new HttpError(409, "WORKFLOW_NOT_ACTIVE", "Only active workflows can be started");
        }
        if (workflow.active_version !== workflowVersion) {
            throw new HttpError(409, "WORKFLOW_VERSION_CHANGED", "Workflow changed while the instance was being created");
        }
        const versionResult = await db.query(
            `SELECT definition
               FROM workflow_versions
              WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
            [tenantId, workflowId, workflowVersion]
        );
        if (!versionResult.rowCount) {
            throw new HttpError(404, "WORKFLOW_VERSION_NOT_FOUND", "Workflow version not found");
        }
        const definition = versionResult.rows[0].definition;
        const stages = [...definition.stages].sort((a, b) => a.order - b.order);
        const firstStage = stages[0];
        if (!firstStage) {
            throw new HttpError(409, "WORKFLOW_HAS_NO_STAGES", "A workflow must have a stage before it can be started");
        }
        const instanceResult = await db.query(
            `INSERT INTO workflow_instances
                (tenant_id, case_id, workflow_id, workflow_version, current_stage_id, created_by)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (tenant_id, case_id) DO NOTHING
             RETURNING id`,
            [tenantId, caseId, workflowId, workflowVersion, firstStage.id, actorId]
        );
        if (!instanceResult.rowCount) {
            throw new HttpError(409, "WORKFLOW_INSTANCE_EXISTS", "This case already has a workflow instance");
        }
        const instanceId = instanceResult.rows[0].id;
        const now = new Date();
        for (const stage of stages) {
            for (const node of [...stage.nodes].sort((a, b) => a.order - b.order)) {
                if (node.kind !== "task") {
                    continue;
                }
                const config = validateNodeConfig("task", node.config);
                const dueAt = config.dueDateRule
                    ? new Date(now.getTime() + config.dueDateRule.durationDays * 86400000)
                    : null;
                const assignmentRule = config.assigneeRule || null;
                const assigneeUserId = assignmentRule && assignmentRule.type === "user" ? assignmentRule.id : null;
                const assigneeTeamId = assignmentRule && assignmentRule.type === "team" ? assignmentRule.id : null;
                await db.query(
                    `INSERT INTO runtime_tasks
                        (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                         stage_id, template_node_id, template_snapshot, assignment_rule,
                         title, description, priority, assignee_user_id, assignee_team_id,
                         due_at, required_for_stage, created_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb,
                             $10, $11, $12, $13, $14, $15, $16, $17)`,
                    [
                        tenantId, caseId, instanceId, workflowId, workflowVersion,
                        stage.id, node.id,
                        JSON.stringify({ id: node.id, kind: node.kind, title: node.title, config }),
                        assignmentRule ? JSON.stringify(assignmentRule) : null,
                        node.title, config.description, config.priority,
                        assigneeUserId, assigneeTeamId, dueAt, config.required, actorId
                    ]
                );
            }
        }
        return loadInstance(db, tenantId, instanceId);
    });
}

async function getWorkflowInstance(tenantId, instanceId) {
    return loadInstance(pool, tenantId, instanceId);
}

async function getWorkflowInstanceByCase(tenantId, caseId) {
    const result = await pool.query(
        `SELECT id
           FROM workflow_instances
          WHERE tenant_id = $1 AND case_id = $2`,
        [tenantId, caseId]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found");
    }
    return getWorkflowInstance(tenantId, result.rows[0].id);
}

async function createTask({
    tenantId, caseId, actorId, input
}) {
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        let workflowInstanceId = null;
        let workflowId = null;
        let workflowVersion = null;
        let stageId = null;
        if (input.workflowInstanceId) {
            const instance = await getInstanceRow(db, tenantId, input.workflowInstanceId, { lock: true });
            if (instance.case_id !== caseId) {
                throw new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found");
            }
            if (instance.status !== "active") {
                throw new HttpError(409, "WORKFLOW_INSTANCE_NOT_ACTIVE", "Tasks cannot be added to an inactive workflow instance");
            }
            const definitionResult = await db.query(
                `SELECT definition FROM workflow_versions
                  WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
                [tenantId, instance.workflow_id, instance.workflow_version]
            );
            const definition = definitionResult.rows[0].definition;
            const stageExists = definition.stages.some((stage) => stage.id === input.stageId);
            if (!stageExists) {
                throw new HttpError(400, "TASK_STAGE_INVALID", "Stage must belong to the workflow instance's pinned version");
            }
            workflowInstanceId = instance.id;
            workflowId = instance.workflow_id;
            workflowVersion = instance.workflow_version;
            stageId = input.stageId;
        } else if (input.requiredForStage) {
            throw new HttpError(400, "TASK_STAGE_REQUIRED", "A required-for-stage task must belong to a workflow instance");
        }

        const taskId = randomUUID();
        const dependencyRows = await resolveDependencies(
            db, tenantId, caseId, taskId, input.dependsOnTaskIds
        );
        const inserted = await db.query(
            `INSERT INTO runtime_tasks
                (id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                 stage_id, title, description, priority, assignee_user_id, assignee_team_id,
                 due_at, required_for_stage, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
             RETURNING id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                       stage_id, template_node_id, title, description, status, priority,
                       assignee_user_id, assignee_team_id, due_at, required_for_stage,
                       created_by, completed_at, cancelled_at, created_at, updated_at`,
            [
                taskId, tenantId, caseId, workflowInstanceId, workflowId, workflowVersion,
                stageId, input.title, input.description, input.priority, input.assigneeUserId,
                input.assigneeTeamId, input.dueDate, input.requiredForStage, actorId
            ]
        );
        for (const dependency of dependencyRows) {
            await db.query(
                `INSERT INTO task_dependencies (tenant_id, case_id, task_id, depends_on_task_id)
                 VALUES ($1, $2, $3, $4)`,
                [tenantId, caseId, taskId, dependency.id]
            );
        }
        return mapTask(inserted.rows[0], dependencyRows.map((row) => row.id));
    });
}

async function getTask(tenantId, taskId) {
    return mapTaskWithDependencies(pool, await loadTask(pool, tenantId, taskId));
}

async function listTasks({ tenantId, caseId, page, size, status }) {
    const values = [tenantId, caseId];
    const filters = ["tenant_id = $1", "case_id = $2"];
    if (status) {
        values.push(status);
        filters.push(`status = $${values.length}`);
    }
    const where = filters.join(" AND ");
    const count = await pool.query(
        `SELECT count(*)::int AS total FROM runtime_tasks WHERE ${where}`,
        values
    );
    values.push(size, page * size);
    const result = await pool.query(
        `SELECT id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                stage_id, template_node_id, title, description, status, priority,
                assignee_user_id, assignee_team_id, due_at, required_for_stage,
                created_by, completed_at, cancelled_at, created_at, updated_at
           FROM runtime_tasks
          WHERE ${where}
          ORDER BY created_at DESC, id
          LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );
    const taskIds = result.rows.map((row) => row.id);
    const dependenciesResult = taskIds.length ? await pool.query(
        `SELECT task_id, depends_on_task_id
           FROM task_dependencies
          WHERE tenant_id = $1 AND case_id = $2 AND task_id = ANY($3::uuid[])`,
        [tenantId, caseId, taskIds]
    ) : { rows: [] };
    const dependenciesByTask = new Map(taskIds.map((id) => [id, []]));
    for (const dependency of dependenciesResult.rows) {
        dependenciesByTask.get(dependency.task_id).push(dependency.depends_on_task_id);
    }
    return {
        content: result.rows.map((row) => mapTask(row, dependenciesByTask.get(row.id))),
        page,
        size,
        totalElements: count.rows[0].total,
        totalPages: Math.ceil(count.rows[0].total / size)
    };
}

async function updateTask({ tenantId, taskId, changes }) {
    return withTransaction(async (db) => {
        const current = await lockTaskForCase(db, tenantId, taskId);
        if (current.status === "completed" || current.status === "cancelled") {
            throw new HttpError(409, "TASK_TERMINAL", "Completed or cancelled tasks cannot be edited");
        }
        const nextRequired = changes.requiredForStage === undefined
            ? current.required_for_stage
            : changes.requiredForStage;
        if (nextRequired && (!current.workflow_instance_id || !current.stage_id)) {
            throw new HttpError(400, "TASK_STAGE_REQUIRED", "A required-for-stage task must belong to a workflow stage");
        }
        if (changes.dependsOnTaskIds !== undefined) {
            const dependencyRows = await resolveDependencies(
                db, tenantId, current.case_id, taskId, changes.dependsOnTaskIds
            );
            const edges = await db.query(
                `SELECT task_id, depends_on_task_id
                   FROM task_dependencies
                  WHERE tenant_id = $1 AND case_id = $2`,
                [tenantId, current.case_id]
            );
            if (wouldCreateDependencyCycle(taskId, dependencyRows.map((row) => row.id), edges.rows)) {
                throw new HttpError(400, "TASK_DEPENDENCY_CYCLE", "Task dependencies cannot contain cycles");
            }
            await db.query("DELETE FROM task_dependencies WHERE task_id = $1", [taskId]);
            for (const dependency of dependencyRows) {
                await db.query(
                    `INSERT INTO task_dependencies (tenant_id, case_id, task_id, depends_on_task_id)
                     VALUES ($1, $2, $3, $4)`,
                    [tenantId, current.case_id, taskId, dependency.id]
                );
            }
        }

        let assigneeUserId = current.assignee_user_id;
        let assigneeTeamId = current.assignee_team_id;
        const changesUser = Object.hasOwn(changes, "assigneeUserId");
        const changesTeam = Object.hasOwn(changes, "assigneeTeamId");
        if (changesUser || changesTeam) {
            assigneeUserId = changesUser ? changes.assigneeUserId : null;
            assigneeTeamId = changesTeam ? changes.assigneeTeamId : null;
        }
        const result = await db.query(
            `UPDATE runtime_tasks
                SET title = $3,
                    description = $4,
                    status = $5,
                    priority = $6,
                    assignee_user_id = $7,
                    assignee_team_id = $8,
                    due_at = $9,
                    required_for_stage = $10,
                    updated_at = now()
              WHERE tenant_id = $1 AND id = $2
              RETURNING id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                        stage_id, template_node_id, title, description, status, priority,
                        assignee_user_id, assignee_team_id, due_at, required_for_stage,
                        created_by, completed_at, cancelled_at, created_at, updated_at`,
            [
                tenantId, taskId, changes.title === undefined ? current.title : changes.title,
                changes.description === undefined ? current.description : changes.description,
                changes.status === undefined ? current.status : changes.status,
                changes.priority === undefined ? current.priority : changes.priority,
                assigneeUserId, assigneeTeamId,
                changes.dueDate === undefined ? current.due_at : changes.dueDate,
                nextRequired
            ]
        );
        return mapTaskWithDependencies(db, result.rows[0]);
    });
}

async function completeTask({ tenantId, taskId }) {
    return withTransaction(async (db) => {
        const current = await lockTaskForCase(db, tenantId, taskId);
        if (current.status === "completed") {
            return mapTaskWithDependencies(db, current);
        }
        if (current.status === "cancelled") {
            throw new HttpError(409, "TASK_TERMINAL", "Cancelled tasks cannot be completed");
        }
        const incomplete = await db.query(
            `SELECT prerequisite.id
               FROM task_dependencies AS dependency
               JOIN runtime_tasks AS prerequisite
                 ON prerequisite.tenant_id = dependency.tenant_id
                AND prerequisite.case_id = dependency.case_id
                AND prerequisite.id = dependency.depends_on_task_id
              WHERE dependency.tenant_id = $1 AND dependency.case_id = $2
                AND dependency.task_id = $3 AND prerequisite.status <> 'completed'`,
            [tenantId, current.case_id, taskId]
        );
        if (incomplete.rowCount) {
            throw new HttpError(409, "TASK_DEPENDENCIES_INCOMPLETE", "Task dependencies must be completed first", incomplete.rows.map((row) => ({
                field: "dependsOnTaskIds",
                code: "INCOMPLETE_DEPENDENCY",
                message: row.id
            })));
        }
        const result = await db.query(
            `UPDATE runtime_tasks
                SET status = 'completed', completed_at = now(), updated_at = now()
              WHERE tenant_id = $1 AND id = $2
              RETURNING id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                        stage_id, template_node_id, title, description, status, priority,
                        assignee_user_id, assignee_team_id, due_at, required_for_stage,
                        created_by, completed_at, cancelled_at, created_at, updated_at`,
            [tenantId, taskId]
        );
        return mapTaskWithDependencies(db, result.rows[0]);
    });
}

async function deleteTask({ tenantId, taskId }) {
    return withTransaction(async (db) => {
        const current = await lockTaskForCase(db, tenantId, taskId);
        if (current.status === "cancelled") {
            return mapTaskWithDependencies(db, current);
        }
        if (current.status === "completed") {
            throw new HttpError(409, "TASK_TERMINAL", "Completed tasks cannot be deleted");
        }
        const dependents = await db.query(
            `SELECT task_id
               FROM task_dependencies
              WHERE tenant_id = $1 AND case_id = $2 AND depends_on_task_id = $3
              LIMIT 1`,
            [tenantId, current.case_id, taskId]
        );
        if (dependents.rowCount) {
            throw new HttpError(409, "TASK_HAS_DEPENDENTS", "A task with dependent tasks cannot be deleted");
        }
        const result = await db.query(
            `UPDATE runtime_tasks
                SET status = 'cancelled', cancelled_at = now(), updated_at = now()
              WHERE tenant_id = $1 AND id = $2
              RETURNING id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                        stage_id, template_node_id, title, description, status, priority,
                        assignee_user_id, assignee_team_id, due_at, required_for_stage,
                        created_by, completed_at, cancelled_at, created_at, updated_at`,
            [tenantId, taskId]
        );
        return mapTaskWithDependencies(db, result.rows[0]);
    });
}

module.exports = {
    createWorkflowInstance,
    getWorkflowInstance,
    getWorkflowInstanceByCase,
    createTask,
    getTask,
    listTasks,
    updateTask,
    completeTask,
    deleteTask
};
