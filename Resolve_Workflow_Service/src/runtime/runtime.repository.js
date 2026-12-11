const { createHash, randomUUID } = require("node:crypto");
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

function mapApproval(row) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        caseId: row.case_id,
        workflowInstanceId: row.workflow_instance_id,
        workflowId: row.workflow_id,
        workflowVersion: row.workflow_version,
        stageId: row.stage_id,
        templateNodeId: row.template_node_id,
        snapshot: row.approval_snapshot,
        approverType: row.approver_type,
        approverId: row.approver_id,
        status: row.status,
        requestedBy: row.requested_by,
        reason: row.request_reason,
        expiresAt: row.expires_at,
        decidedBy: row.decided_by,
        decisionNote: row.decision_note,
        decidedAt: row.decided_at,
        expiredAt: row.expired_at,
        requestSubmissions: Array.isArray(row.request_submissions) ? row.request_submissions : [],
        feedback: Array.isArray(row.feedback) ? row.feedback : [],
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

const approvalEventTypes = {
    requested: {
        eventType: "ApprovalRequested",
        topic: "resolve.approval.requested"
    },
    approved: {
        eventType: "ApprovalCompleted",
        topic: "resolve.approval.completed",
        decision: "APPROVED"
    },
    rejected: {
        eventType: "ApprovalCompleted",
        topic: "resolve.approval.completed",
        decision: "REJECTED"
    },
    changes_requested: {
        eventType: "ApprovalChangesRequested",
        topic: "resolve.approval.changes_requested"
    },
    expired: {
        eventType: "ApprovalCompleted",
        topic: "resolve.approval.completed",
        decision: "EXPIRED"
    }
};

async function enqueueApprovalEvent(
    db,
    approval,
    type,
    actorId,
    { requestId, traceId, recipientUserIds = [] } = {}
) {
    const eventId = randomUUID();
    const timestamp = new Date().toISOString();
    const event = approvalEventTypes[type];
    const eventType = event.eventType;
    const payload = {
        eventId,
        eventType,
        eventVersion: 1,
        tenantId: approval.tenant_id,
        actorId: actorId || null,
        resourceType: "APPROVAL",
        resourceId: approval.id,
        timestamp,
        ...(requestId ? { requestId } : {}),
        ...(traceId ? { traceId } : {}),
        metadata: {
            approvalId: approval.id,
            caseId: approval.case_id,
            ...(type === "requested" ? {
                approverId: approval.approver_type === "user" ? approval.approver_id : null,
                requiredRole: approval.approver_type === "role" ? approval.approver_id : null,
                requesterUserId: approval.requested_by,
                reason: approval.request_reason,
                expiresAt: approval.expires_at
            } : {
                decision: event.decision,
                decisionNote: approval.decision_note,
                decidedAt: approval.decided_at,
                expiredAt: approval.expired_at,
                requesterUserId: approval.requested_by,
                approverId: approval.approver_type === "user" ? approval.approver_id : null,
                requiredRole: approval.approver_type === "role" ? approval.approver_id : null,
                ...(type === "changes_requested"
                    ? {
                        recipientUserIds,
                        feedbackText: approval.decision_note
                    }
                    : {})
            })
        }
    };
    await db.query(
        `INSERT INTO workflow_event_outbox
            (event_id, tenant_id, topic, aggregate_type, aggregate_id, event_type, payload)
         VALUES ($1, $2, $3, 'approval', $4, $5, $6::jsonb)`,
        [
            eventId,
            approval.tenant_id,
            event.topic,
            approval.id,
            eventType,
            JSON.stringify(payload)
        ]
    );
}

async function enqueueTaskEvent(db, task, eventType, actorId, { requestId, traceId } = {}) {
    const topic = eventType === "TaskCreated"
        ? "resolve.task.created"
        : "resolve.task.completed";
    const payload = {
        eventId: randomUUID(),
        eventType,
        eventVersion: 1,
        tenantId: task.tenant_id,
        actorId: actorId || null,
        resourceType: "TASK",
        resourceId: task.id,
        timestamp: new Date().toISOString(),
        ...(requestId ? { requestId } : {}),
        ...(traceId ? { traceId } : {}),
        metadata: eventType === "TaskCreated"
            ? {
                taskId: task.id,
                caseId: task.case_id,
                assignedToUserId: task.assignee_user_id,
                assignedToTeamId: task.assignee_team_id,
                recipientUserIds: [...new Set([task.created_by, task.assignee_user_id].filter(Boolean))]
            }
            : {
                taskId: task.id,
                caseId: task.case_id,
                completedAt: new Date(task.completed_at).toISOString(),
                recipientUserIds: [...new Set([task.created_by, task.assignee_user_id].filter(Boolean))]
            }
    };
    await db.query(
        `INSERT INTO workflow_event_outbox
            (event_id, tenant_id, topic, aggregate_type, aggregate_id, event_type, payload)
         VALUES ($1, $2, $3, 'task', $4, $5, $6::jsonb)`,
        [payload.eventId, task.tenant_id, topic, task.id, eventType, JSON.stringify(payload)]
    );
}

async function createStageApprovals(db, {
    tenantId, caseId, instanceId, workflowId, workflowVersion, actorId,
    stage, approvalReasons = {}, approvalRoleIds = {}, requestId, traceId
}) {
    const now = new Date();
    for (const node of [...stage.nodes].sort((a, b) => a.order - b.order)) {
        if (node.kind !== "approval") {
            continue;
        }
        const config = validateNodeConfig("approval", node.config);
        if (!config.approver) {
            throw new HttpError(409, "APPROVAL_APPROVER_REQUIRED", "Every approval node requires an assigned user or role");
        }
        const approverId = config.approver.type === "role"
            ? approvalRoleIds[config.approver.id.toLowerCase()]
            : config.approver.id;
        if (!approverId) {
            throw new HttpError(409, "APPROVAL_APPROVER_INVALID", "Approval approver could not be resolved");
        }
        const requestReason = approvalReasons[node.id.toLowerCase()] ||
            `Workflow entered "${stage.name}"; approval required for "${node.title}".`;
        const expiresAt = config.expiresInHours
            ? new Date(now.getTime() + config.expiresInHours * 3600000)
            : null;
        const insertedApproval = await db.query(
            `INSERT INTO runtime_approvals
                (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                 stage_id, template_node_id, approval_snapshot, approver_type,
                 approver_id, requested_by, request_reason, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13)
             RETURNING *`,
            [
                tenantId, caseId, instanceId, workflowId, workflowVersion,
                stage.id, node.id,
                JSON.stringify({ id: node.id, kind: node.kind, title: node.title, config }),
                config.approver.type,
                approverId,
                actorId,
                requestReason,
                expiresAt
            ]
        );
        await enqueueApprovalEvent(
            db,
            insertedApproval.rows[0],
            "requested",
            actorId,
            { requestId, traceId }
        );
    }
}

async function expirePendingApprovals(db, { tenantId, caseId, workflowInstanceId, approvalId }) {
    const values = [tenantId];
    const filters = [
        "tenant_id = $1",
        "status IN ('pending', 'changes_requested')",
        "expires_at IS NOT NULL",
        "expires_at <= now()"
    ];
    for (const [column, value] of [
        ["case_id", caseId],
        ["workflow_instance_id", workflowInstanceId],
        ["id", approvalId]
    ]) {
        if (value) {
            values.push(value);
            filters.push(`${column} = $${values.length}`);
        }
    }
    const expired = await db.query(
        `SELECT id
           FROM runtime_approvals
          WHERE ${filters.join(" AND ")}
          FOR UPDATE`,
        values
    );
    for (const row of expired.rows) {
        const result = await db.query(
            `UPDATE runtime_approvals
                SET status = 'expired',
                    decided_by = NULL,
                    decision_note = NULL,
                    decided_at = NULL,
                    decision_idempotency_key = NULL,
                    decision_fingerprint = NULL,
                    expired_at = now(),
                    updated_at = now()
              WHERE tenant_id = $1 AND id = $2
                AND status IN ('pending', 'changes_requested')
              RETURNING *`,
            [tenantId, row.id]
        );
        if (result.rowCount) {
            await enqueueApprovalEvent(db, result.rows[0], "expired");
        }
    }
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

async function loadApproval(db, tenantId, approvalId, { lock = false } = {}) {
    const result = await db.query(
        `SELECT *
           FROM runtime_approvals
          WHERE tenant_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
        [tenantId, approvalId]
    );
    if (!result.rowCount) {
        throw new HttpError(404, "APPROVAL_NOT_FOUND", "Approval not found");
    }
    return result.rows[0];
}

async function loadInstance(db, tenantId, instanceId, { lock = false } = {}) {
    const row = await getInstanceRow(db, tenantId, instanceId, { lock });
    await expirePendingApprovals(db, { tenantId, workflowInstanceId: instanceId });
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
        const [incomplete, approvals] = await Promise.all([
            db.query(
                `SELECT id
                   FROM runtime_tasks
                  WHERE tenant_id = $1 AND workflow_instance_id = $2
                    AND stage_id = $3 AND required_for_stage = true
                    AND status <> 'completed'
                  ORDER BY created_at, id`,
                [tenantId, instanceId, row.current_stage_id]
            ),
            db.query(
                `SELECT id, status
                   FROM runtime_approvals
                  WHERE tenant_id = $1 AND workflow_instance_id = $2 AND stage_id = $3
                  ORDER BY created_at, id`,
                [tenantId, instanceId, row.current_stage_id]
            )
        ]);
        const pendingApprovalIds = approvals.rows
            .filter((approval) =>
                approval.status === "pending" || approval.status === "changes_requested"
            )
            .map((approval) => approval.id);
        const rejectedApprovalIds = approvals.rows
            .filter((approval) => approval.status === "rejected")
            .map((approval) => approval.id);
        const expiredApprovalIds = approvals.rows
            .filter((approval) => approval.status === "expired")
            .map((approval) => approval.id);
        stageGate = {
            stageId: currentStage.id,
            requiredTasksComplete: incomplete.rowCount === 0,
            incompleteRequiredTaskIds: incomplete.rows.map((task) => task.id),
            approvalsComplete: pendingApprovalIds.length === 0 &&
                rejectedApprovalIds.length === 0 && expiredApprovalIds.length === 0,
            pendingApprovalIds,
            rejectedApprovalIds,
            expiredApprovalIds
        };
    }
    return mapInstance(row, currentStage ? {
        id: currentStage.id,
        name: currentStage.name,
        order: currentStage.order
    } : null, stageGate);
}

async function createWorkflowInstance({
    tenantId, caseId, workflowId, workflowVersion, actorId,
    approvalReasons = {}, approvalRoleIds = {}, idempotencyKey, requestId, traceId
}) {
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        const canonicalReasons = Object.fromEntries(
            Object.entries(approvalReasons).sort(([left], [right]) => left.localeCompare(right))
        );
        const requestFingerprint = createHash("sha256").update(JSON.stringify({
            workflowId,
            approvalReasons: canonicalReasons
        })).digest("hex");
        const existingRequest = await db.query(
            `SELECT request_fingerprint, response_body
               FROM workflow_instance_idempotency
              WHERE tenant_id = $1 AND case_id = $2 AND idempotency_key = $3
              FOR UPDATE`,
            [tenantId, caseId, idempotencyKey]
        );
        if (existingRequest.rowCount) {
            if (existingRequest.rows[0].request_fingerprint !== requestFingerprint) {
                throw new HttpError(409, "WORKFLOW_IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different workflow request");
            }
            return existingRequest.rows[0].response_body;
        }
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
        await createStageApprovals(db, {
            tenantId,
            caseId,
            instanceId,
            workflowId,
            workflowVersion,
            actorId,
            stage: firstStage,
            approvalReasons,
            approvalRoleIds,
            requestId,
            traceId
        });
        for (const stage of stages) {
            for (const node of [...stage.nodes].sort((a, b) => a.order - b.order)) {
                if (node.kind === "approval") {
                    continue;
                }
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
        const instance = await loadInstance(db, tenantId, instanceId);
        await db.query(
            `INSERT INTO workflow_instance_idempotency
                (tenant_id, case_id, idempotency_key, request_fingerprint,
                 workflow_instance_id, response_body)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [tenantId, caseId, idempotencyKey, requestFingerprint, instanceId, JSON.stringify(instance)]
        );
        return instance;
    });
}

async function getWorkflowInstance(tenantId, instanceId) {
    const reference = await getInstanceRow(pool, tenantId, instanceId);
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, reference.case_id);
        return loadInstance(db, tenantId, instanceId);
    });
}

async function getWorkflowInstanceReference(tenantId, instanceId) {
    const reference = await getInstanceRow(pool, tenantId, instanceId);
    return { caseId: reference.case_id };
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

async function getApproval(tenantId, approvalId) {
    const reference = await loadApproval(pool, tenantId, approvalId);
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, reference.case_id);
        await expirePendingApprovals(db, { tenantId, approvalId });
        const approval = await loadApproval(db, tenantId, reference.id);
        approval.request_submissions = await listApprovalSubmissions(db, tenantId, approvalId);
        approval.feedback = await listApprovalFeedback(db, tenantId, approvalId);
        return mapApproval(approval);
    });
}

async function getApprovalReference(tenantId, approvalId) {
    const reference = await loadApproval(pool, tenantId, approvalId);
    return { caseId: reference.case_id };
}

async function listApprovals({ tenantId, caseId, page, size, status }) {
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        await expirePendingApprovals(db, { tenantId, caseId });
        const values = [tenantId, caseId];
        const filters = ["tenant_id = $1", "case_id = $2"];
        if (status) {
            values.push(status);
            filters.push(`status = $${values.length}`);
        }
        const where = filters.join(" AND ");
        const count = await db.query(
            `SELECT count(*)::int AS total
               FROM runtime_approvals
              WHERE ${where}`,
            values
        );
        values.push(size, page * size);
        const result = await db.query(
            `SELECT approval.*,
                    COALESCE((
                        SELECT json_agg(json_build_object(
                            'id', submission.id,
                            'requesterUserId', submission.requester_user_id,
                            'requestText', submission.request_text,
                            'createdAt', submission.created_at
                        ) ORDER BY submission.created_at, submission.id)
                          FROM runtime_approval_submissions submission
                         WHERE submission.tenant_id = approval.tenant_id
                           AND submission.approval_id = approval.id
                    ), '[]'::json) AS request_submissions,
                    COALESCE((
                        SELECT json_agg(json_build_object(
                            'id', feedback.id,
                            'reviewerUserId', feedback.reviewer_user_id,
                            'feedbackText', feedback.feedback_text,
                            'createdAt', feedback.created_at
                        ) ORDER BY feedback.created_at, feedback.id)
                          FROM runtime_approval_feedback feedback
                         WHERE feedback.tenant_id = approval.tenant_id
                           AND feedback.approval_id = approval.id
                    ), '[]'::json) AS feedback
               FROM runtime_approvals approval
              WHERE ${where}
              ORDER BY approval.created_at DESC, approval.id
              LIMIT $${values.length - 1} OFFSET $${values.length}`,
            values
        );
        return {
            content: result.rows.map(mapApproval),
            page,
            size,
            totalElements: count.rows[0].total,
            totalPages: Math.ceil(count.rows[0].total / size)
        };
    });
}

async function listApprovalSubmissions(db, tenantId, approvalId) {
    const result = await db.query(
        `SELECT id,
                requester_user_id AS "requesterUserId",
                request_text AS "requestText",
                created_at AS "createdAt"
           FROM runtime_approval_submissions
          WHERE tenant_id = $1 AND approval_id = $2
          ORDER BY created_at, id`,
        [tenantId, approvalId]
    );
    return result.rows;
}

async function listApprovalFeedback(db, tenantId, approvalId) {
    const result = await db.query(
        `SELECT id,
                reviewer_user_id AS "reviewerUserId",
                feedback_text AS "feedbackText",
                created_at AS "createdAt"
           FROM runtime_approval_feedback
          WHERE tenant_id = $1 AND approval_id = $2
          ORDER BY created_at, id`,
        [tenantId, approvalId]
    );
    return result.rows;
}

async function createApprovalSubmission({ tenantId, approvalId, requesterUserId, requestText }) {
    return withTransaction(async (db) => {
        const reference = await loadApproval(db, tenantId, approvalId);
        await lockCaseTasks(db, tenantId, reference.case_id);
        await expirePendingApprovals(db, { tenantId, approvalId });
        const approval = await loadApproval(db, tenantId, approvalId, { lock: true });
        if (approval.status !== "pending" && approval.status !== "changes_requested") {
            throw new HttpError(409, "APPROVAL_NOT_PENDING", "Requests can only be submitted to an open approval");
        }
        const result = await db.query(
            `INSERT INTO runtime_approval_submissions
                (tenant_id, approval_id, requester_user_id, request_text)
             VALUES ($1, $2, $3, $4)
             RETURNING id,
                       requester_user_id AS "requesterUserId",
                       request_text AS "requestText",
                       created_at AS "createdAt"`,
            [tenantId, approvalId, requesterUserId, requestText]
        );
        if (approval.status === "changes_requested") {
            const reopened = await db.query(
                `UPDATE runtime_approvals
                    SET status = 'pending',
                        decided_by = NULL,
                        decision_note = NULL,
                        decided_at = NULL,
                        decision_idempotency_key = NULL,
                        decision_fingerprint = NULL,
                        updated_at = now()
                  WHERE tenant_id = $1 AND id = $2
                  RETURNING *`,
                [tenantId, approvalId]
            );
            await enqueueApprovalEvent(db, reopened.rows[0], "requested", requesterUserId);
        }
        return result.rows[0];
    });
}

async function countPendingApprovalsByCase(tenantId) {
    const result = await pool.query(
        `SELECT case_id, count(*)::int AS total
           FROM runtime_approvals
          WHERE tenant_id = $1 AND status IN ('pending', 'changes_requested')
            AND (expires_at IS NULL OR expires_at > now())
          GROUP BY case_id`,
        [tenantId]
    );
    return result.rows.map((row) => ({ caseId: row.case_id, total: row.total }));
}

async function createApproval({
    tenantId, caseId, actorId, input, requestId, traceId
}) {
    return withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        const instance = await getInstanceRow(db, tenantId, input.workflowInstanceId, { lock: true });
        if (instance.case_id !== caseId) {
            throw new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found");
        }
        if (instance.status !== "active") {
            throw new HttpError(409, "WORKFLOW_INSTANCE_NOT_ACTIVE", "Approvals cannot be added to an inactive workflow instance");
        }
        if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
            throw new HttpError(400, "APPROVAL_EXPIRATION_INVALID", "Approval expiration must be in the future");
        }
        const version = await db.query(
            `SELECT definition
               FROM workflow_versions
              WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
            [tenantId, instance.workflow_id, instance.workflow_version]
        );
        if (!version.rowCount) {
            throw new HttpError(500, "WORKFLOW_VERSION_MISSING", "Pinned workflow version is unavailable");
        }
        const stage = version.rows[0].definition.stages
            .find((candidate) => candidate.id === input.stageId);
        if (!stage) {
            throw new HttpError(400, "APPROVAL_STAGE_INVALID", "Stage must belong to the workflow instance's pinned version");
        }
        const approvalSnapshot = {
            kind: "approval",
            title: input.title,
            config: {
                approver: input.approver,
                reasonRequired: true
            }
        };
        const inserted = await db.query(
            `INSERT INTO runtime_approvals
                (tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                 stage_id, approval_snapshot, approver_type, approver_id, requested_by,
                 request_reason, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
             RETURNING *`,
            [
                tenantId, caseId, instance.id, instance.workflow_id, instance.workflow_version,
                input.stageId, JSON.stringify(approvalSnapshot), input.approver.type,
                input.approver.id, actorId, input.reason, input.expiresAt
            ]
        );
        await enqueueApprovalEvent(
            db, inserted.rows[0], "requested", actorId, { requestId, traceId }
        );
        return mapApproval(inserted.rows[0]);
    });
}

async function decideApproval({
    tenantId, approvalId, actorId, decision, decisionNote = "",
    idempotencyKey, requestId, traceId
}) {
    const fingerprint = createHash("sha256").update(JSON.stringify({
        tenantId,
        approvalId,
        actorId,
        decision,
        decisionNote
    })).digest("hex");
    const outcome = await withTransaction(async (db) => {
        const reference = await loadApproval(db, tenantId, approvalId);
        await lockCaseTasks(db, tenantId, reference.case_id);
        await db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [`approval-decision:${tenantId}:${idempotencyKey}`]
        );
        const approval = await loadApproval(db, tenantId, approvalId, { lock: true });
        const priorKey = await db.query(
            `SELECT id, decision_fingerprint
               FROM runtime_approvals
              WHERE tenant_id = $1 AND decision_idempotency_key = $2`,
            [tenantId, idempotencyKey]
        );
        if (priorKey.rowCount) {
            if (priorKey.rows[0].id === approvalId &&
                priorKey.rows[0].decision_fingerprint === fingerprint) {
                return { response: mapApproval(approval) };
            }
            return {
                failure: {
                    status: 409,
                    code: "IDEMPOTENCY_KEY_REUSED",
                    message: "Idempotency key was already used for a different approval decision"
                }
            };
        }
        if (approval.status !== "pending") {
            return {
                failure: {
                    status: 409,
                    code: approval.status === "expired" ? "APPROVAL_EXPIRED" : "APPROVAL_ALREADY_DECIDED",
                    message: approval.status === "expired"
                        ? "Expired approvals cannot be decided"
                        : "Approval has already been decided"
                }
            };
        }
        if (approval.expires_at && new Date(approval.expires_at).getTime() <= Date.now()) {
            await expirePendingApprovals(db, { tenantId, approvalId });
            return {
                failure: {
                    status: 409,
                    code: "APPROVAL_EXPIRED",
                    message: "Expired approvals cannot be decided"
                }
            };
        }
        const updated = await db.query(
            `UPDATE runtime_approvals
                SET status = $3,
                    decided_by = $4,
                    decision_note = $5,
                    decided_at = now(),
                    decision_idempotency_key = $6,
                    decision_fingerprint = $7,
                    updated_at = now()
              WHERE tenant_id = $1 AND id = $2
              RETURNING *`,
            [
                tenantId, approvalId, decision, actorId, decisionNote,
                idempotencyKey, fingerprint
            ]
        );
        const eventOptions = { requestId, traceId };
        if (decision === "changes_requested") {
            const submissions = await listApprovalSubmissions(db, tenantId, approvalId);
            eventOptions.recipientUserIds = [
                ...new Set([
                    approval.requested_by,
                    ...submissions.map((submission) => submission.requesterUserId)
                ])
            ];
            await db.query(
                `INSERT INTO runtime_approval_feedback
                    (tenant_id, approval_id, reviewer_user_id, feedback_text)
                 VALUES ($1, $2, $3, $4)`,
                [tenantId, approvalId, actorId, decisionNote]
            );
        }
        await enqueueApprovalEvent(db, updated.rows[0], decision, actorId, eventOptions);
        return { response: mapApproval(updated.rows[0]) };
    });
    if (outcome.failure) {
        const { status, code, message } = outcome.failure;
        throw new HttpError(status, code, message);
    }
    return outcome.response;
}

async function advanceWorkflowStage({
    tenantId, caseId, workflowId, operationId, requestedBy,
    expectedCaseVersion, convictionNote, idempotencyKey, approvalRoleIds = {}
}) {
    const fingerprint = createHash("sha256").update(JSON.stringify({
        tenantId,
        caseId,
        workflowId,
        operationId,
        requestedBy,
        expectedCaseVersion,
        convictionNote,
        idempotencyKey
    })).digest("hex");

    const outcome = await withTransaction(async (db) => {
        await lockCaseTasks(db, tenantId, caseId);
        const instanceResult = await db.query(
            `SELECT id, tenant_id, case_id, workflow_id, workflow_version,
                    status, current_stage_id
               FROM workflow_instances
              WHERE tenant_id = $1 AND case_id = $2 AND workflow_id = $3
              FOR UPDATE`,
            [tenantId, caseId, workflowId]
        );
        if (!instanceResult.rowCount) {
            throw new HttpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance not found");
        }
        const instance = instanceResult.rows[0];

        const [byOperation, byKey] = await Promise.all([
            db.query(
                `SELECT operation_id, tenant_id, case_id, workflow_instance_id, workflow_id,
                        workflow_version, idempotency_key, request_fingerprint, state, response_body
                   FROM workflow_stage_advances
                  WHERE operation_id = $1
                  FOR UPDATE`,
                [operationId]
            ),
            db.query(
                `SELECT operation_id, tenant_id, case_id, workflow_instance_id, workflow_id,
                        workflow_version, idempotency_key, request_fingerprint, state, response_body
                   FROM workflow_stage_advances
                  WHERE tenant_id = $1 AND case_id = $2 AND idempotency_key = $3
                  FOR UPDATE`,
                [tenantId, caseId, idempotencyKey]
            )
        ]);
        if (byOperation.rowCount || byKey.rowCount) {
            const existing = byOperation.rows[0] || byKey.rows[0];
            if ((byOperation.rowCount && byKey.rowCount &&
                    byOperation.rows[0].operation_id !== byKey.rows[0].operation_id) ||
                existing.tenant_id !== tenantId ||
                existing.case_id !== caseId ||
                existing.workflow_instance_id !== instance.id ||
                existing.workflow_id !== workflowId ||
                existing.workflow_version !== instance.workflow_version ||
                existing.idempotency_key !== idempotencyKey ||
                existing.request_fingerprint !== fingerprint) {
                throw new HttpError(409, "WORKFLOW_OPERATION_CONFLICT", "Operation ID or idempotency key was already used for a different request");
            }
            return existing.state === "advanced"
                ? { response: existing.response_body }
                : { failure: existing.response_body };
        }

        const persistFailure = async (status, code, message, errors) => {
            const failure = { status, code, message };
            if (errors) {
                failure.errors = errors;
            }
            await db.query(
                `INSERT INTO workflow_stage_advances
                    (operation_id, tenant_id, case_id, workflow_instance_id, workflow_id,
                     workflow_version, idempotency_key, request_fingerprint,
                     expected_case_version, requested_by, conviction_note, state, response_body)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'rejected', $12::jsonb)`,
                [
                    operationId, tenantId, caseId, instance.id, workflowId,
                    instance.workflow_version, idempotencyKey, fingerprint,
                    expectedCaseVersion, requestedBy, convictionNote, JSON.stringify(failure)
                ]
            );
            return { failure };
        };

        const priorAdvance = await db.query(
            `SELECT operation_id
               FROM workflow_stage_advances
              WHERE tenant_id = $1 AND case_id = $2
                AND expected_case_version = $3 AND state = 'advanced'`,
            [tenantId, caseId, expectedCaseVersion]
        );
        if (priorAdvance.rowCount) {
            return persistFailure(
                409,
                "WORKFLOW_STAGE_VERSION_CONFLICT",
                "A workflow stage has already advanced for this case version"
            );
        }
        if (instance.status !== "active") {
            return persistFailure(
                409,
                "WORKFLOW_INSTANCE_NOT_ACTIVE",
                "The workflow instance has already completed or been cancelled"
            );
        }

        const versionResult = await db.query(
            `SELECT definition
               FROM workflow_versions
              WHERE tenant_id = $1 AND workflow_id = $2 AND version = $3`,
            [tenantId, workflowId, instance.workflow_version]
        );
        if (!versionResult.rowCount) {
            throw new HttpError(500, "WORKFLOW_VERSION_MISSING", "Pinned workflow version is unavailable");
        }
        const stages = [...versionResult.rows[0].definition.stages]
            .sort((left, right) => left.order - right.order);
        const currentIndex = stages.findIndex((stage) => stage.id === instance.current_stage_id);
        if (currentIndex < 0) {
            throw new HttpError(500, "WORKFLOW_STAGE_MISSING", "Current stage is not present in the pinned workflow version");
        }
        const currentStage = stages[currentIndex];
        await expirePendingApprovals(db, {
            tenantId,
            caseId,
            workflowInstanceId: instance.id
        });
        const [incompleteTasks, approvals] = await Promise.all([
            db.query(
                `SELECT id
                   FROM runtime_tasks
                  WHERE tenant_id = $1 AND workflow_instance_id = $2 AND stage_id = $3
                    AND required_for_stage = true AND status <> 'completed'
                  ORDER BY created_at, id`,
                [tenantId, instance.id, currentStage.id]
            ),
            db.query(
                `SELECT id, status
                   FROM runtime_approvals
                  WHERE tenant_id = $1 AND workflow_instance_id = $2 AND stage_id = $3
                  ORDER BY created_at, id`,
                [tenantId, instance.id, currentStage.id]
            )
        ]);
        if (incompleteTasks.rowCount) {
            return persistFailure(
                409,
                "WORKFLOW_REQUIRED_TASKS_INCOMPLETE",
                "All required tasks for the current stage must be completed first",
                incompleteTasks.rows.map((task) => ({
                    field: "requiredTaskIds",
                    code: "TASK_INCOMPLETE",
                    message: task.id
                }))
            );
        }
        const rejectedApprovalIds = approvals.rows
            .filter((approval) => approval.status === "rejected")
            .map((approval) => approval.id);
        if (rejectedApprovalIds.length) {
            return persistFailure(
                409,
                "WORKFLOW_APPROVALS_REJECTED",
                "Rejected approvals prevent the current stage from advancing",
                rejectedApprovalIds.map((id) => ({
                    field: "approvalIds",
                    code: "APPROVAL_REJECTED",
                    message: id
                }))
            );
        }
        const expiredApprovalIds = approvals.rows
            .filter((approval) => approval.status === "expired")
            .map((approval) => approval.id);
        if (expiredApprovalIds.length) {
            return persistFailure(
                409,
                "WORKFLOW_APPROVALS_EXPIRED",
                "Expired approvals must be replaced before the current stage can advance",
                expiredApprovalIds.map((id) => ({
                    field: "approvalIds",
                    code: "APPROVAL_EXPIRED",
                    message: id
                }))
            );
        }
        const pendingApprovalIds = approvals.rows
            .filter((approval) =>
                approval.status === "pending" || approval.status === "changes_requested"
            )
            .map((approval) => approval.id);
        if (pendingApprovalIds.length) {
            return persistFailure(
                409,
                "WORKFLOW_APPROVALS_PENDING",
                "All approvals for the current stage must be approved first",
                pendingApprovalIds.map((id) => ({
                    field: "approvalIds",
                    code: "APPROVAL_PENDING",
                    message: id
                }))
            );
        }

        const nextStage = stages[currentIndex + 1];
        const advancedAt = new Date().toISOString();
        const response = {
            workflowInstanceId: instance.id,
            stageId: nextStage ? nextStage.id : currentStage.id,
            stageName: nextStage ? nextStage.name : currentStage.name,
            advancedAt
        };
        if (nextStage) {
            await db.query(
                `UPDATE workflow_instances
                    SET current_stage_id = $1, updated_at = now()
                  WHERE tenant_id = $2 AND id = $3`,
                [nextStage.id, tenantId, instance.id]
            );
        } else {
            await db.query(
                `UPDATE workflow_instances
                    SET status = 'completed', completed_at = now(), updated_at = now()
                  WHERE tenant_id = $1 AND id = $2`,
                [tenantId, instance.id]
            );
        }
        await db.query(
            `INSERT INTO workflow_stage_advances
                (operation_id, tenant_id, case_id, workflow_instance_id, workflow_id,
                 workflow_version, idempotency_key, request_fingerprint,
                 expected_case_version, requested_by, conviction_note, state, response_body)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'advanced', $12::jsonb)`,
            [
                operationId, tenantId, caseId, instance.id, workflowId,
                instance.workflow_version, idempotencyKey, fingerprint,
                expectedCaseVersion, requestedBy, convictionNote, JSON.stringify(response)
            ]
        );
        const eventId = randomUUID();
        const stageEvent = {
            eventId,
            eventType: "WorkflowStageAdvanced",
            eventVersion: 1,
            tenantId,
            actorId: requestedBy,
            resourceType: "CASE",
            resourceId: caseId,
            timestamp: advancedAt,
            metadata: {
                caseId,
                workflowId,
                workflowInstanceId: instance.id,
                workflowVersion: instance.workflow_version,
                fromStageId: currentStage.id,
                toStageId: nextStage ? nextStage.id : currentStage.id,
                operationId,
                completed: !nextStage,
                convictionNote
            }
        };
        await db.query(
            `INSERT INTO workflow_event_outbox
                (event_id, tenant_id, topic, aggregate_type, aggregate_id, event_type, payload)
             VALUES ($1, $2, 'resolve.workflow.stageadvanced', 'workflow_instance', $3, $4, $5::jsonb)`,
            [eventId, tenantId, instance.id, stageEvent.eventType, JSON.stringify(stageEvent)]
        );
        if (nextStage) {
            await createStageApprovals(db, {
                tenantId,
                caseId,
                instanceId: instance.id,
                workflowId,
                workflowVersion: instance.workflow_version,
                actorId: requestedBy,
                stage: nextStage,
                approvalRoleIds
            });
        }
        return { response };
    });

    if (outcome.failure) {
        const { status, code, message, errors } = outcome.failure;
        throw new HttpError(status, code, message, errors);
    }
    return outcome.response;
}

async function checkCaseLifecycleEligibility({
    tenantId, caseId, workflowId, targetLifecycleState
}) {
    return withTransaction(async (db) => {
        const instanceResult = await db.query(
            `SELECT id, workflow_id, status, current_stage_id
               FROM workflow_instances
              WHERE tenant_id = $1 AND case_id = $2
              FOR UPDATE`,
            [tenantId, caseId]
        );
        if (!instanceResult.rowCount) {
            throw new HttpError(409, "WORKFLOW_INSTANCE_REQUIRED", "A workflow instance is required for this case transition");
        }
        const instance = instanceResult.rows[0];
        if (instance.workflow_id !== workflowId) {
            throw new HttpError(409, "CASE_WORKFLOW_MISMATCH", "Workflow instance does not match the case workflow");
        }

        await expirePendingApprovals(db, {
            tenantId,
            caseId,
            workflowInstanceId: instance.id
        });

        if (targetLifecycleState === "RESOLVED") {
            if (instance.status !== "completed") {
                throw new HttpError(409, "WORKFLOW_NOT_COMPLETE", "The workflow must be complete before the case can be resolved");
            }
            return { eligible: true };
        }

        const incompleteTasks = await db.query(
            `SELECT id
               FROM runtime_tasks
              WHERE tenant_id = $1 AND workflow_instance_id = $2 AND stage_id = $3
                AND required_for_stage = true AND status <> 'completed'
              ORDER BY created_at, id`,
            [tenantId, instance.id, instance.current_stage_id]
        );
        if (incompleteTasks.rowCount) {
            throw new HttpError(
                409,
                "WORKFLOW_REQUIRED_TASKS_INCOMPLETE",
                "All required tasks for the current stage must be completed first",
                incompleteTasks.rows.map((task) => ({
                    field: "requiredTaskIds",
                    code: "TASK_INCOMPLETE",
                    message: task.id
                }))
            );
        }
        if (targetLifecycleState === "REVIEW") {
            return { eligible: true };
        }

        const approvals = await db.query(
            `SELECT id, status
               FROM runtime_approvals
              WHERE tenant_id = $1 AND workflow_instance_id = $2 AND stage_id = $3
              ORDER BY created_at, id`,
            [tenantId, instance.id, instance.current_stage_id]
        );
        if (targetLifecycleState === "APPROVED") {
            if (!approvals.rowCount) {
                throw new HttpError(409, "WORKFLOW_APPROVAL_REQUIRED", "A recorded approval decision is required before approval");
            }
            const blocked = approvals.rows.filter((approval) => approval.status !== "approved");
            if (blocked.length) {
                throw new HttpError(
                    409,
                    "WORKFLOW_APPROVALS_INCOMPLETE",
                    "All current-stage approvals must be approved first",
                    blocked.map((approval) => ({
                        field: "approvalIds",
                        code: `APPROVAL_${approval.status.toUpperCase()}`,
                        message: approval.id
                    }))
                );
            }
            return { eligible: true };
        }

        const rejected = approvals.rows.some((approval) => approval.status === "rejected");
        const unresolved = approvals.rows.filter((approval) =>
            approval.status === "pending" ||
            approval.status === "changes_requested" ||
            approval.status === "expired"
        );
        if (!rejected || unresolved.length) {
            throw new HttpError(
                409,
                "WORKFLOW_REJECTION_REQUIRED",
                "A rejected approval decision with no unresolved approvals is required",
                unresolved.map((approval) => ({
                    field: "approvalIds",
                    code: `APPROVAL_${approval.status.toUpperCase()}`,
                    message: approval.id
                }))
            );
        }
        return { eligible: true };
    });
}

async function createTask({
    tenantId, caseId, actorId, input, requestId, traceId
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
        await enqueueTaskEvent(db, inserted.rows[0], "TaskCreated", actorId, { requestId, traceId });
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

async function listAssignedTasks({ tenantId, assigneeUserId, page, size, status }) {
    const values = [tenantId, assigneeUserId];
    const filters = ["tenant_id = $1", "assignee_user_id = $2"];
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
          WHERE tenant_id = $1 AND task_id = ANY($2::uuid[])`,
        [tenantId, taskIds]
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

async function countSearchTaskCandidates({ tenantId, q, status }) {
    const values = [tenantId, `%${q.replace(/[\\%_]/g, '\\$&')}%`];
    const filters = [
        "tenant_id = $1",
        "(title ILIKE $2 ESCAPE E'\\\\' OR description ILIKE $2 ESCAPE E'\\\\')"
    ];
    if (status) {
        values.push(status);
        filters.push(`status = $${values.length}`);
    }
    const result = await pool.query(
        `SELECT count(*)::int AS total FROM runtime_tasks WHERE ${filters.join(" AND ")}`,
        values
    );
    return result.rows[0].total;
}

async function searchTaskBatch({ tenantId, q, status, limit, offset }) {
    const values = [tenantId, `%${q.replace(/[\\%_]/g, '\\$&')}%`];
    const filters = [
        "tenant_id = $1",
        "(title ILIKE $2 ESCAPE E'\\\\' OR description ILIKE $2 ESCAPE E'\\\\')"
    ];
    if (status) {
        values.push(status);
        filters.push(`status = $${values.length}`);
    }
    const rankQuery = q.replace(/[\\%_]/g, '\\$&').toLowerCase();
    values.push(q.toLowerCase(), `${rankQuery}%`);
    const exactIndex = values.length - 1;
    const prefixIndex = values.length;
    values.push(limit, offset);
    const result = await pool.query(
        `SELECT id, tenant_id, case_id, workflow_instance_id, workflow_id, workflow_version,
                stage_id, template_node_id, title, description, status, priority,
                assignee_user_id, assignee_team_id, due_at, required_for_stage,
                created_by, completed_at, cancelled_at, created_at, updated_at
           FROM runtime_tasks
          WHERE ${filters.join(" AND ")}
          ORDER BY CASE
                WHEN lower(title) = $${exactIndex} OR lower(description) = $${exactIndex} THEN 0
                WHEN lower(title) LIKE $${prefixIndex} OR lower(description) LIKE $${prefixIndex} THEN 1
              ELSE 2
            END, updated_at DESC, id
          LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );
    const taskIds = result.rows.map((row) => row.id);
    const dependenciesResult = taskIds.length ? await pool.query(
        `SELECT task_id, depends_on_task_id
           FROM task_dependencies
          WHERE tenant_id = $1 AND task_id = ANY($2::uuid[])`,
        [tenantId, taskIds]
    ) : { rows: [] };
    const dependenciesByTask = new Map(taskIds.map((id) => [id, []]));
    for (const dependency of dependenciesResult.rows) {
        dependenciesByTask.get(dependency.task_id).push(dependency.depends_on_task_id);
    }
    return result.rows.map((row) => mapTask(row, dependenciesByTask.get(row.id)));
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
        if (current.workflow_instance_id && changes.requiredForStage !== undefined &&
            changes.requiredForStage !== current.required_for_stage) {
            throw new HttpError(409, "TASK_STAGE_GATE_IMMUTABLE", "The required-for-stage setting cannot be changed after a task is attached to a workflow stage");
        }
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

async function completeTask({ tenantId, taskId, actorId, requestId, traceId }) {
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
        await enqueueTaskEvent(db, result.rows[0], "TaskCompleted", actorId, { requestId, traceId });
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
    getWorkflowInstanceReference,
    getWorkflowInstanceByCase,
    createApproval,
    getApproval,
    getApprovalReference,
    listApprovals,
    createApprovalSubmission,
    countPendingApprovalsByCase,
    decideApproval,
    advanceWorkflowStage,
    checkCaseLifecycleEligibility,
    createTask,
    getTask,
    listTasks,
    listAssignedTasks,
    countSearchTaskCandidates,
    searchTaskBatch,
    updateTask,
    completeTask,
    deleteTask
};
