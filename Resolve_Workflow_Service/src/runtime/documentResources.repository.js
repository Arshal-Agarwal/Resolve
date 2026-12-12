const { pool } = require("../db/pool");

async function getDocumentResource({ tenantId, resourceType, resourceId }) {
    let result;
    if (resourceType === "workflow") {
        result = await pool.query(
            `SELECT id, tenant_id
               FROM workflows
              WHERE tenant_id = $1 AND id = $2`,
            [tenantId, resourceId]
        );
        if (!result.rowCount) return null;
        return {
            resourceType,
            resourceId: result.rows[0].id,
            organizationId: result.rows[0].tenant_id,
            caseId: null
        };
    }

    if (resourceType === "case_task" || resourceType === "workflow_task") {
        result = await pool.query(
            `SELECT id, tenant_id, case_id, workflow_instance_id, assignee_user_id
               FROM runtime_tasks
              WHERE tenant_id = $1 AND id = $2`,
            [tenantId, resourceId]
        );
        if (result.rowCount) {
            const task = result.rows[0];
            if ((resourceType === "case_task") !== (task.workflow_instance_id === null)) {
                return null;
            }
            return {
                resourceType,
                resourceId: task.id,
                organizationId: task.tenant_id,
                caseId: task.case_id,
                assigneeUserId: task.assignee_user_id
            };
        }
        if (resourceType !== "workflow_task") return null;

        result = await pool.query(
            `SELECT node.id, workflow.tenant_id
               FROM workflow_nodes node
               JOIN workflow_stages stage ON stage.id = node.stage_id
               JOIN workflows workflow ON workflow.id = stage.workflow_id
              WHERE workflow.tenant_id = $1 AND node.id = $2`,
            [tenantId, resourceId]
        );
        if (!result.rowCount) return null;
        return {
            resourceType,
            resourceId: result.rows[0].id,
            organizationId: result.rows[0].tenant_id,
            caseId: null
        };
    }

    if (resourceType === "approval") {
        result = await pool.query(
            `SELECT id, tenant_id, case_id, status
               FROM runtime_approvals
              WHERE tenant_id = $1 AND id = $2`,
            [tenantId, resourceId]
        );
        if (!result.rowCount) return null;
        return {
            resourceType,
            resourceId: result.rows[0].id,
            organizationId: result.rows[0].tenant_id,
            caseId: result.rows[0].case_id,
            approvalSubmittable: ["pending", "changes_requested"].includes(result.rows[0].status)
        };
    }

    return null;
}

module.exports = { getDocumentResource };
