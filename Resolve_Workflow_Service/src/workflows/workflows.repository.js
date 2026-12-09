const { randomUUID } = require("node:crypto");
const { pool } = require("../db/pool");
const { HttpError } = require("../errors/HttpError");
const { validateNodeConfig, validateNodeTree } = require("./validation");

function mapWorkflow(row, stages) {
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        status: row.status,
        version: row.active_version,
        revision: row.revision,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        archivedAt: row.archived_at,
        stages
    };
}

async function loadAggregate(db, tenantId, workflowId, { lock = false } = {}) {
    const result = await db.query(
        `SELECT id, tenant_id, name, description, status, revision, active_version,
                created_by, updated_by, archived_at, created_at, updated_at
           FROM workflows
          WHERE tenant_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
        [tenantId, workflowId]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
    }
    const workflow = result.rows[0];
    const stageResult = await db.query(
        `SELECT id, name, description, sort_order, created_at, updated_at
           FROM workflow_stages
          WHERE workflow_id = $1
          ORDER BY sort_order, id`,
        [workflowId]
    );
    const stageIds = stageResult.rows.map((stage) => stage.id);
    const nodeResult = stageIds.length ? await db.query(
        `SELECT id, stage_id, parent_id, kind, title, config, sort_order, created_at, updated_at
           FROM workflow_nodes
          WHERE stage_id = ANY($1::uuid[])
          ORDER BY sort_order, id`,
        [stageIds]
    ) : { rows: [] };
    const nodesByStage = new Map(stageIds.map((id) => [id, []]));
    for (const node of nodeResult.rows) {
        nodesByStage.get(node.stage_id).push({
            id: node.id,
            stageId: node.stage_id,
            parentId: node.parent_id,
            kind: node.kind,
            title: node.title,
            config: node.config,
            order: node.sort_order,
            createdAt: node.created_at,
            updatedAt: node.updated_at
        });
    }
    const stages = stageResult.rows.map((stage) => ({
        id: stage.id,
        name: stage.name,
        description: stage.description,
        order: stage.sort_order,
        createdAt: stage.created_at,
        updatedAt: stage.updated_at,
        nodes: nodesByStage.get(stage.id)
    }));
    return { row: workflow, item: mapWorkflow(workflow, stages) };
}

function snapshotDefinition(item) {
    return {
        id: item.id,
        name: item.name,
        description: item.description,
        status: "active",
        version: item.version,
        stages: item.stages.map((stage) => ({
            id: stage.id,
            name: stage.name,
            description: stage.description,
            order: stage.order,
            nodes: stage.nodes.map((node) => ({
                id: node.id,
                stageId: node.stageId,
                parentId: node.parentId,
                kind: node.kind,
                title: node.title,
                config: node.config,
                order: node.order
            }))
        }))
    };
}

async function persistDefinition(db, tenantId, workflowId, actorId, aggregate, { name, description } = {}) {
    const { row } = aggregate;
    const versioned = row.status === "active";
    const updated = await db.query(
        `UPDATE workflows
            SET name = $3,
                description = $4,
                revision = revision + 1,
                active_version = CASE WHEN status = 'active' THEN active_version + 1 ELSE active_version END,
                updated_by = $5,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING id, tenant_id, name, description, status, revision, active_version,
                    created_by, updated_by, archived_at, created_at, updated_at`,
        [tenantId, workflowId, name === undefined ? row.name : name,
            description === undefined ? row.description : description, actorId]
    );
    row.name = updated.rows[0].name;
    row.description = updated.rows[0].description;
    row.revision = updated.rows[0].revision;
    row.active_version = updated.rows[0].active_version;
    row.updated_at = updated.rows[0].updated_at;
    await db.query("DELETE FROM workflow_stages WHERE workflow_id = $1", [workflowId]);
    for (const stage of aggregate.item.stages) {
        await db.query(
            `INSERT INTO workflow_stages
                (id, workflow_id, name, description, sort_order, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now()), COALESCE($7::timestamptz, now()))`,
            [stage.id, workflowId, stage.name, stage.description, stage.order,
                stage.createdAt || null, stage.updatedAt || null]
        );
    }
    for (const stage of aggregate.item.stages) {
        validateNodeTree(stage.nodes);
        for (const node of stage.nodes) {
            node.config = validateNodeConfig(node.kind, node.config);
            await db.query(
                `INSERT INTO workflow_nodes
                    (id, stage_id, parent_id, kind, title, config, sort_order, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7,
                    COALESCE($8::timestamptz, now()), COALESCE($9::timestamptz, now()))`,
                [node.id, stage.id, node.parentId, node.kind, node.title,
                    JSON.stringify(node.config), node.order, node.createdAt || null, node.updatedAt || null]
            );
        }
    }
    aggregate.row = updated.rows[0];
    aggregate.item = (await loadAggregate(db, tenantId, workflowId)).item;
    if (versioned) {
        await db.query(
            `INSERT INTO workflow_versions (workflow_id, tenant_id, version, definition, created_by)
             VALUES ($1, $2, $3, $4::jsonb, $5)`,
            [workflowId, tenantId, aggregate.item.version,
                JSON.stringify(snapshotDefinition(aggregate.item)), actorId]
        );
    }
    return aggregate.item;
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

async function getWorkflow(tenantId, workflowId) {
    const { item } = await loadAggregate(pool, tenantId, workflowId);
    return item;
}

async function createWorkflow({ tenantId, actorId, name, description }) {
    return withTransaction(async (db) => {
        const result = await db.query(
            `INSERT INTO workflows (tenant_id, name, description, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $4) RETURNING id`,
            [tenantId, name, description, actorId]
        );
        return (await loadAggregate(db, tenantId, result.rows[0].id)).item;
    });
}

async function updateWorkflow({ tenantId, workflowId, actorId, changes }) {
    return withTransaction(async (db) => {
        const aggregate = await loadAggregate(db, tenantId, workflowId, { lock: true });
        if (aggregate.row.status === "archived") {
            throw new HttpError(409, "WORKFLOW_ARCHIVED", "Archived workflows cannot be edited");
        }
        return persistDefinition(db, tenantId, workflowId, actorId, aggregate, changes);
    });
}

async function mutateDefinition({ tenantId, workflowId, actorId, mutate }) {
    return withTransaction(async (db) => {
        const aggregate = await loadAggregate(db, tenantId, workflowId, { lock: true });
        if (aggregate.row.status === "archived") {
            throw new HttpError(409, "WORKFLOW_ARCHIVED", "Archived workflows cannot be edited");
        }
        await mutate(aggregate.item);
        return persistDefinition(db, tenantId, workflowId, actorId, aggregate);
    });
}

async function activateWorkflow({ tenantId, workflowId, actorId }) {
    return withTransaction(async (db) => {
        const aggregate = await loadAggregate(db, tenantId, workflowId, { lock: true });
        if (aggregate.row.status === "archived") {
            throw new HttpError(409, "WORKFLOW_ARCHIVED", "Archived workflows cannot be activated");
        }
        if (aggregate.row.status === "active") {
            return aggregate.item;
        }
        const updated = await db.query(
            `UPDATE workflows
                SET status = 'active', active_version = 1, revision = revision + 1,
                    updated_by = $3, updated_at = now()
              WHERE tenant_id = $1 AND id = $2
              RETURNING id, tenant_id, name, description, status, revision, active_version,
                        created_by, updated_by, archived_at, created_at, updated_at`,
            [tenantId, workflowId, actorId]
        );
        aggregate.row = updated.rows[0];
        aggregate.item = (await loadAggregate(db, tenantId, workflowId)).item;
        await db.query(
            `INSERT INTO workflow_versions (workflow_id, tenant_id, version, definition, created_by)
             VALUES ($1, $2, 1, $3::jsonb, $4)`,
            [workflowId, tenantId, JSON.stringify(snapshotDefinition(aggregate.item)), actorId]
        );
        return aggregate.item;
    });
}

async function archiveWorkflow({ tenantId, workflowId, actorId }) {
    return withTransaction(async (db) => {
        const aggregate = await loadAggregate(db, tenantId, workflowId, { lock: true });
        if (aggregate.row.status !== "archived") {
            const result = await db.query(
                `UPDATE workflows
                    SET status = 'archived', archived_at = now(), revision = revision + 1,
                        updated_by = $3, updated_at = now()
                  WHERE tenant_id = $1 AND id = $2
                  RETURNING status, revision, archived_at, updated_at`,
                [tenantId, workflowId, actorId]
            );
            Object.assign(aggregate.row, result.rows[0]);
        }
        return mapWorkflow(aggregate.row, aggregate.item.stages);
    });
}

async function listWorkflows({ tenantId, status, q, page, size }) {
    const values = [tenantId];
    const filters = ["tenant_id = $1"];
    if (status) {
        values.push(status);
        filters.push(`status = $${values.length}`);
    }
    if (q) {
        values.push(`%${q.replace(/[\\%_]/g, "\\$&")}%`);
        filters.push(`(name ILIKE $${values.length} ESCAPE E'\\\\' OR description ILIKE $${values.length} ESCAPE E'\\\\')`);
    }
    const where = filters.join(" AND ");
    const count = await pool.query(`SELECT count(*)::int AS total FROM workflows WHERE ${where}`, values);
    let orderBy = "updated_at DESC, id";
    if (q) {
        const rankQuery = q.replace(/[\\%_]/g, "\\$&").toLowerCase();
        values.push(q.toLowerCase(), `${rankQuery}%`);
        const exactIndex = values.length - 1;
        const prefixIndex = values.length;
        orderBy = `CASE
            WHEN lower(name) = $${exactIndex} OR lower(description) = $${exactIndex} THEN 0
            WHEN lower(name) LIKE $${prefixIndex} OR lower(description) LIKE $${prefixIndex} THEN 1
            ELSE 2
          END, updated_at DESC, id`;
    }
    values.push(size, page * size);
    const result = await pool.query(
        `SELECT id, name, description, status, revision, active_version, created_by,
                updated_by, archived_at, created_at, updated_at
           FROM workflows
          WHERE ${where}
           ORDER BY ${orderBy}
          LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );
    return {
        content: result.rows.map((row) => mapWorkflow(row, [])),
        page,
        size,
        totalElements: count.rows[0].total,
        totalPages: Math.ceil(count.rows[0].total / size)
    };
}

async function listVersions(tenantId, workflowId) {
    await loadAggregate(pool, tenantId, workflowId);
    const result = await pool.query(
        `SELECT version, definition, created_by, created_at
           FROM workflow_versions
          WHERE tenant_id = $1 AND workflow_id = $2
          ORDER BY version DESC`,
        [tenantId, workflowId]
    );
    return result.rows.map((row) => ({
        version: row.version,
        createdBy: row.created_by,
        createdAt: row.created_at,
        definition: row.definition
    }));
}

async function getVersion(tenantId, workflowId, version) {
    await loadAggregate(pool, tenantId, workflowId);
    const result = await pool.query(
        `SELECT definition, created_by, created_at
           FROM workflow_versions
          WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
        [tenantId, workflowId, version]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "WORKFLOW_VERSION_NOT_FOUND", "Workflow version not found");
    }
    return {
        ...result.rows[0].definition,
        createdBy: result.rows[0].created_by,
        createdAt: result.rows[0].created_at
    };
}

function assertExactOrder(currentItems, ids, resourceName) {
    const currentIds = new Set(currentItems.map((item) => item.id.toLowerCase()));
    if (ids.length !== currentIds.size || ids.some((id) => !currentIds.has(id.toLowerCase()))) {
        throw new HttpError(400, "WORKFLOW_INVALID_ORDER", `Order must include every ${resourceName} exactly once`);
    }
}

async function reorderStages(params, ids) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            assertExactOrder(item.stages, ids, "stage");
            const ordered = ids.map((id) => item.stages.find((stage) => stage.id.toLowerCase() === id.toLowerCase()));
            ordered.forEach((stage, order) => {
                if (stage.order !== order) {
                    stage.updatedAt = new Date();
                }
                stage.order = order;
            });
            item.stages = ordered;
        }
    });
}

async function addStage({ tenantId, workflowId, actorId, stage }) {
    return mutateDefinition({
        tenantId,
        workflowId,
        actorId,
        mutate(item) {
            item.stages.push({
                id: randomUUID(),
                name: stage.name,
                description: stage.description,
                order: item.stages.length,
                nodes: []
            });
        }
    });
}

async function updateStage(params, stageId, changes) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const stage = item.stages.find((entry) => entry.id === stageId);
            if (!stage) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            Object.assign(stage, changes);
            stage.updatedAt = new Date();
        }
    });
}

async function deleteStage(params, stageId) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const index = item.stages.findIndex((entry) => entry.id === stageId);
            if (index < 0) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            item.stages.splice(index, 1);
            item.stages.forEach((stage, order) => {
                if (stage.order !== order) {
                    stage.updatedAt = new Date();
                }
                stage.order = order;
            });
        }
    });
}

async function addNode(params, stageId, input) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const stage = item.stages.find((entry) => entry.id === stageId);
            if (!stage) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            const node = {
                id: randomUUID(),
                stageId,
                parentId: input.parentId,
                kind: input.kind,
                title: input.title,
                config: validateNodeConfig(input.kind, input.config),
                order: stage.nodes.length
            };
            stage.nodes.push(node);
            validateNodeTree(stage.nodes);
        }
    });
}

async function updateNode(params, stageId, nodeId, changes) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const stage = item.stages.find((entry) => entry.id === stageId);
            if (!stage) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            const node = stage.nodes.find((entry) => entry.id === nodeId);
            if (!node) {
                throw new HttpError(404, "WORKFLOW_NODE_NOT_FOUND", "Workflow node not found");
            }
            Object.assign(node, changes);
            if (changes.config !== undefined) {
                node.config = validateNodeConfig(node.kind, changes.config);
            }
            node.updatedAt = new Date();
            validateNodeTree(stage.nodes);
        }
    });
}

async function deleteNode(params, stageId, nodeId) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const stage = item.stages.find((entry) => entry.id === stageId);
            if (!stage) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            if (!stage.nodes.some((node) => node.id === nodeId)) {
                throw new HttpError(404, "WORKFLOW_NODE_NOT_FOUND", "Workflow node not found");
            }
            const removed = new Set([nodeId]);
            let changed = true;
            while (changed) {
                changed = false;
                for (const node of stage.nodes) {
                    if (node.parentId && removed.has(node.parentId) && !removed.has(node.id)) {
                        removed.add(node.id);
                        changed = true;
                    }
                }
            }
            stage.nodes = stage.nodes.filter((node) => !removed.has(node.id));
            stage.nodes.forEach((node, order) => {
                if (node.order !== order) {
                    node.updatedAt = new Date();
                }
                node.order = order;
            });
        }
    });
}

async function reorderNodes(params, stageId, ids) {
    return mutateDefinition({
        ...params,
        mutate(item) {
            const stage = item.stages.find((entry) => entry.id === stageId);
            if (!stage) {
                throw new HttpError(404, "WORKFLOW_STAGE_NOT_FOUND", "Workflow stage not found");
            }
            assertExactOrder(stage.nodes, ids, "node");
            stage.nodes = ids.map((id) => stage.nodes.find((node) => node.id.toLowerCase() === id.toLowerCase()));
            stage.nodes.forEach((node, order) => {
                if (node.order !== order) {
                    node.updatedAt = new Date();
                }
                node.order = order;
            });
        }
    });
}

async function getVersionNumber(value) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        throw new HttpError(400, "WORKFLOW_INVALID_VERSION", "Version must be a positive integer");
    }
    return parsed;
}

module.exports = {
    getWorkflow,
    createWorkflow,
    updateWorkflow,
    activateWorkflow,
    archiveWorkflow,
    listWorkflows,
    listVersions,
    getVersion,
    addStage,
    updateStage,
    deleteStage,
    reorderStages,
    addNode,
    updateNode,
    deleteNode,
    reorderNodes,
    getVersionNumber
};
