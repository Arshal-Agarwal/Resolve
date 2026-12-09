const { randomUUID } = require("node:crypto");
const { pool } = require("../db/pool");
const { HttpError } = require("../errors/HttpError");
const { toCaseResponse, toHistoryResponse } = require("./caseMapper");
const { assertValidTransition, requiresWorkflowGate } = require("./caseLifecycle");
const { enqueueCaseEvent } = require("../events/eventOutbox");

function caseRecipients(row, includeCreator = false) {
    return {
        recipientUserIds: [...new Set([
            row.owner_user_id,
            ...(row.assigned_user_ids || []),
            ...(includeCreator ? [row.created_by] : [])
        ].filter(Boolean))],
        recipientTeamIds: [...new Set(row.assigned_team_ids || [])]
    };
}

const CASE_COLUMNS = `
    id, tenant_id, case_ref, title, summary, priority, lifecycle_state,
    blocked_at, block_reason, created_by, owner_user_id,
    assigned_user_ids, assigned_team_ids, assigned_role_ids,
    related_user_ids, related_role_ids, workflow_id, archived_at,
    version, created_at, updated_at
`;

function addFilter(filters, clauses, values, sql, value) {
    values.push(value);
    clauses.push(sql.replace("?", `$${values.length}`));
}

function buildFilters(tenantId, filters = {}) {
    const values = [tenantId];
    const clauses = ["tenant_id = $1", "archived_at IS NULL"];

    if (filters.lifecycleState) {
        addFilter(filters, clauses, values, "lifecycle_state = ?", filters.lifecycleState);
    }
    if (filters.priority) {
        addFilter(filters, clauses, values, "priority = ?", filters.priority);
    }
    if (filters.workflowId) {
        addFilter(filters, clauses, values, "workflow_id = ?", filters.workflowId);
    }
    if (filters.ownerUserId) {
        addFilter(filters, clauses, values, "owner_user_id = ?", filters.ownerUserId);
    }
    if (filters.assignedUserId) {
        addFilter(filters, clauses, values, "?::uuid = ANY(assigned_user_ids)", filters.assignedUserId);
    }
    if (filters.assignedTeamId) {
        addFilter(filters, clauses, values, "?::uuid = ANY(assigned_team_ids)", filters.assignedTeamId);
    }
    if (filters.createdBy) {
        addFilter(filters, clauses, values, "created_by = ?", filters.createdBy);
    }
    if (filters.q) {
        values.push(`%${filters.q.replace(/[\\%_]/g, "\\$&")}%`);
        const index = values.length;
        clauses.push(`(case_ref ILIKE $${index} ESCAPE E'\\\\' OR title ILIKE $${index} ESCAPE E'\\\\' OR summary ILIKE $${index} ESCAPE E'\\\\')`);
    }
    if (filters.status === "resolved") {
        clauses.push("lifecycle_state = 'RESOLVED'");
    } else if (filters.status === "blocked") {
        clauses.push("(lifecycle_state = 'REJECTED' OR (blocked_at IS NOT NULL AND lifecycle_state <> 'RESOLVED'))");
    } else if (filters.status === "in_review") {
        clauses.push("lifecycle_state IN ('REVIEW', 'APPROVED') AND blocked_at IS NULL");
    } else if (filters.status === "open") {
        clauses.push("lifecycle_state IN ('OPEN', 'ASSIGNED', 'INVESTIGATION', 'REOPENED') AND blocked_at IS NULL");
    }

    return { clauses, values };
}

function getSortColumn(sort) {
    return {
        createdAt: "created_at",
        updatedAt: "updated_at",
        ref: "case_ref",
        title: "title",
        priority: "priority"
    }[sort] || "created_at";
}

async function findCase(tenantId, caseId, { includeArchived = false, executor = pool } = {}) {
    const result = await executor.query(
        `SELECT ${CASE_COLUMNS}
         FROM cases
         WHERE tenant_id = $1 AND id = $2${includeArchived ? "" : " AND archived_at IS NULL"}`,
        [tenantId, caseId]
    );
    return result.rows[0] || null;
}

async function assertNoPendingWorkflowAdvance(client, tenantId, caseId) {
    const pending = await client.query(
        `SELECT 1 FROM case_command_idempotency
         WHERE tenant_id = $1 AND case_id = $2
           AND command_type = 'WORKFLOW_STAGE_ADVANCE' AND state = 'PENDING'
         LIMIT 1`,
        [tenantId, caseId]
    );
    if (pending.rowCount) {
        throw new HttpError(409, "WORKFLOW_STAGE_ADVANCE_IN_PROGRESS", "A workflow stage advancement is already in progress");
    }
}

async function countCandidates({ tenantId, filters }) {
    const { clauses, values } = buildFilters(tenantId, filters);
    const result = await pool.query(
        `SELECT COUNT(*)::int AS total FROM cases WHERE ${clauses.join(" AND ")}`,
        values
    );
    return result.rows[0].total;
}

async function listCandidateBatch({ tenantId, filters, sort, sortDirection, limit, offset }) {
    const { clauses, values } = buildFilters(tenantId, filters);
    let orderBy = `${getSortColumn(sort)} ${sortDirection.toUpperCase()}, id ASC`;
    if (filters.q) {
        const rankQuery = filters.q.replace(/[\\%_]/g, "\\$&").toLowerCase();
        values.push(filters.q.toLowerCase(), `${rankQuery}%`);
        const exactIndex = values.length - 1;
        const prefixIndex = values.length;
        orderBy = `CASE
            WHEN lower(case_ref) = $${exactIndex} OR lower(title) = $${exactIndex} OR lower(summary) = $${exactIndex} THEN 0
            WHEN lower(case_ref) LIKE $${prefixIndex} OR lower(title) LIKE $${prefixIndex} OR lower(summary) LIKE $${prefixIndex} THEN 1
            ELSE 2
          END, ${getSortColumn(sort)} ${sortDirection.toUpperCase()}, id ASC`;
    }
    values.push(limit, offset);
    const result = await pool.query(
        `SELECT ${CASE_COLUMNS}
         FROM cases
         WHERE ${clauses.join(" AND ")}
         ORDER BY ${orderBy}
         LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );
    return result.rows;
}

async function createCase({
    tenantId,
    actorId,
    caseData,
    idempotencyKey,
    requestFingerprint,
    requestId,
    traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [`case-create:${tenantId}:${idempotencyKey}`]
        );
        const existing = await client.query(
            `SELECT request_fingerprint, status_code, response_body
             FROM case_idempotency_keys
             WHERE tenant_id = $1 AND idempotency_key = $2`,
            [tenantId, idempotencyKey]
        );
        if (existing.rowCount) {
            const previous = existing.rows[0];
            if (previous.request_fingerprint !== requestFingerprint) {
                throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different request body");
            }
            await client.query("COMMIT");
            return {
                replayed: true,
                statusCode: previous.status_code,
                case: previous.response_body
            };
        }

        const sequenceResult = await client.query("SELECT nextval('case_reference_sequence') AS value");
        const sequenceValue = String(sequenceResult.rows[0].value).padStart(8, "0");
        const year = new Date().getUTCFullYear();
        const caseRef = `CASE-${year}-${sequenceValue}`;
        const caseId = randomUUID();
        const insert = await client.query(
            `INSERT INTO cases (
                id, tenant_id, case_ref, title, summary, priority, created_by,
                owner_user_id, assigned_user_ids, assigned_team_ids,
                assigned_role_ids, related_user_ids, related_role_ids, workflow_id
             ) VALUES (
                $1, $2, $3, $4, $5, $6, $7,
                $8, $9::uuid[], $10::uuid[], $11::text[],
                $12::uuid[], $13::text[], $14
             )
             RETURNING ${CASE_COLUMNS}`,
            [
                caseId,
                tenantId,
                caseRef,
                caseData.title,
                caseData.summary || "",
                caseData.priority || "MEDIUM",
                actorId,
                caseData.ownerUserId ?? null,
                caseData.assignedUserIds || [],
                caseData.assignedTeamIds || [],
                caseData.assignedRoleIds || [],
                caseData.relatedUserIds || [],
                caseData.relatedRoleIds || [],
                caseData.workflowId ?? null
            ]
        );
        const row = insert.rows[0];
        const responseBody = toCaseResponse(row);
        if (caseData.workflowId) {
            const workflowInstanceKey = "case-workflow-instance:" + tenantId + ":" + caseId;
            await client.query(
                "INSERT INTO case_workflow_instance_provisioning (" +
                    "tenant_id, case_id, workflow_id, idempotency_key, requested_by, " +
                    "approval_reasons, request_id, trace_id" +
                ") VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)",
                [tenantId, caseId, caseData.workflowId, workflowInstanceKey, actorId,
                    JSON.stringify(caseData.workflowApprovalReasons || {}), requestId, traceId]
            );
        }
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'CASE_CREATED', $4, $5::jsonb, $6, $7)`,
            [
                tenantId,
                caseId,
                actorId,
                Object.keys(caseData),
                JSON.stringify(responseBody),
                requestId,
                traceId
            ]
        );
        const assignmentFields = [
            "ownerUserId",
            "assignedUserIds",
            "assignedTeamIds",
            "assignedRoleIds",
            "relatedUserIds",
            "relatedRoleIds"
        ].filter((field) => Object.hasOwn(caseData, field));
        const hasInitialAssignment = assignmentFields.some((field) =>
            Array.isArray(caseData[field]) ? caseData[field].length > 0 : Boolean(caseData[field])
        );
        if (assignmentFields.length > 0 && hasInitialAssignment) {
            const initialAssignments = Object.fromEntries(assignmentFields.map((field) => [field, caseData[field]]));
            const emptyAssignments = Object.fromEntries(assignmentFields.map((field) => [
                field,
                Array.isArray(caseData[field]) ? [] : null
            ]));
            await client.query(
                `INSERT INTO case_assignment_history (
                    tenant_id, case_id, actor_id, previous_assignments, new_assignments,
                    changed_fields, case_version, request_id, trace_id
                 ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, 1, $7, $8)`,
                [tenantId, caseId, actorId, JSON.stringify(emptyAssignments),
                    JSON.stringify(initialAssignments), assignmentFields, requestId, traceId]
            );
            const recipients = caseRecipients(row);
            await enqueueCaseEvent(client, {
                tenantId, actorId, caseId, eventType: "CaseAssigned", requestId, traceId,
                metadata: {
                    caseId,
                    previousAssignee: null,
                    newAssignee: row.owner_user_id || row.assigned_user_ids?.[0] || null,
                    assignedUserIds: row.assigned_user_ids || [],
                    assignedTeamIds: row.assigned_team_ids || [],
                    ...recipients
                }
            });
        }
        await client.query(
            `INSERT INTO case_idempotency_keys (
                tenant_id, idempotency_key, request_fingerprint, case_id,
                status_code, response_body
             ) VALUES ($1, $2, $3, $4, 201, $5::jsonb)`,
            [tenantId, idempotencyKey, requestFingerprint, caseId, JSON.stringify(responseBody)]
        );
        await enqueueCaseEvent(client, {
            tenantId, actorId, caseId, eventType: "CaseCreated", requestId, traceId,
            metadata: { caseId, ...caseRecipients(row) }
        });
        await client.query("COMMIT");
        return { replayed: false, statusCode: 201, case: responseBody };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function findIdempotentCreate({ tenantId, idempotencyKey, requestFingerprint }) {
    const result = await pool.query(
        `SELECT request_fingerprint, status_code, response_body
         FROM case_idempotency_keys
         WHERE tenant_id = $1 AND idempotency_key = $2`,
        [tenantId, idempotencyKey]
    );
    if (!result.rowCount) return null;
    const previous = result.rows[0];
    if (previous.request_fingerprint !== requestFingerprint) {
        throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different request body");
    }
    return {
        replayed: true,
        statusCode: previous.status_code,
        case: previous.response_body
    };
}

async function updateCase({
    tenantId,
    caseId,
    actorId,
    expectedVersion,
    changes,
    requestId,
    traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) {
            throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        }
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);
        if (current.workflow_id && Object.hasOwn(changes, "workflowId") &&
            changes.workflowId !== current.workflow_id) {
            throw new HttpError(409, "CASE_WORKFLOW_IMMUTABLE", "The assigned workflow cannot be changed after it is set");
        }

        const columns = {
            title: "title",
            summary: "summary",
            priority: "priority",
            workflowId: "workflow_id"
        };
        const currentValues = {
            title: current.title,
            summary: current.summary,
            priority: current.priority,
            workflowId: current.workflow_id
        };
        const changedFields = Object.keys(changes).filter((field) =>
            JSON.stringify(currentValues[field]) !== JSON.stringify(changes[field])
        );
        if (changedFields.length === 0) {
            await client.query("COMMIT");
            return toCaseResponse(current);
        }

        const values = [];
        const sets = changedFields.map((field) => {
            values.push(changes[field]);
            const cast = field === "assignedRoleIds" || field === "relatedRoleIds" ? "::text[]" :
                field.endsWith("Ids") ? "::uuid[]" : "";
            return `${columns[field]} = $${values.length}${cast}`;
        });
        values.push(caseId, tenantId);
        const update = await client.query(
            `UPDATE cases
             SET ${sets.join(", ")}, version = version + 1, updated_at = now()
             WHERE id = $${values.length - 1} AND tenant_id = $${values.length}
             RETURNING ${CASE_COLUMNS}`,
            values
        );
        const updated = update.rows[0];
        if (!current.workflow_id && updated.workflow_id) {
            await client.query(
                "INSERT INTO case_workflow_instance_provisioning (" +
                    "tenant_id, case_id, workflow_id, idempotency_key, requested_by, " +
                    "approval_reasons, request_id, trace_id" +
                ") VALUES ($1, $2, $3, $4, $5, '{}'::jsonb, $6, $7) " +
                "ON CONFLICT (tenant_id, case_id) DO NOTHING",
                [tenantId, caseId, updated.workflow_id,
                    "case-workflow-instance:" + tenantId + ":" + caseId,
                    actorId, requestId, traceId]
            );
        }
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'CASE_UPDATED', $4, $5::jsonb, $6::jsonb, $7, $8)`,
            [
                tenantId,
                caseId,
                actorId,
                changedFields,
                JSON.stringify(toCaseResponse(current)),
                JSON.stringify(toCaseResponse(updated)),
                requestId,
                traceId
            ]
        );
        await enqueueCaseEvent(client, {
            tenantId, actorId, caseId, eventType: "CaseUpdated", requestId, traceId,
            metadata: { caseId, changedFields, ...caseRecipients(updated) }
        });
        await client.query("COMMIT");
        return toCaseResponse(updated);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function archiveCase({ tenantId, caseId, actorId, expectedVersion, requestId, traceId }) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) {
            throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        }
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);

        const update = await client.query(
            `UPDATE cases
             SET archived_at = now(), version = version + 1, updated_at = now()
             WHERE id = $1 AND tenant_id = $2
             RETURNING ${CASE_COLUMNS}`,
            [caseId, tenantId]
        );
        const archived = update.rows[0];
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'CASE_ARCHIVED', ARRAY['archivedAt'], $4::jsonb, $5::jsonb, $6, $7)`,
            [
                tenantId,
                caseId,
                actorId,
                JSON.stringify(toCaseResponse(current)),
                JSON.stringify(toCaseResponse(archived)),
                requestId,
                traceId
            ]
        );
        await enqueueCaseEvent(client, {
            tenantId, actorId, caseId, eventType: "CaseArchived", requestId, traceId,
            metadata: { caseId }
        });
        await client.query("COMMIT");
        return toCaseResponse(archived);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function updateAssignments({
    tenantId, caseId, actorId, expectedVersion, changes, requestId, traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }

        const columnMap = {
            ownerUserId: "owner_user_id",
            assignedUserIds: "assigned_user_ids",
            assignedTeamIds: "assigned_team_ids",
            assignedRoleIds: "assigned_role_ids",
            relatedUserIds: "related_user_ids",
            relatedRoleIds: "related_role_ids"
        };
        const currentValues = {
            ownerUserId: current.owner_user_id,
            assignedUserIds: current.assigned_user_ids,
            assignedTeamIds: current.assigned_team_ids,
            assignedRoleIds: current.assigned_role_ids,
            relatedUserIds: current.related_user_ids,
            relatedRoleIds: current.related_role_ids
        };
        const changedFields = Object.keys(changes).filter((field) =>
            JSON.stringify(currentValues[field]) !== JSON.stringify(changes[field])
        );
        if (changedFields.length === 0) {
            await client.query("COMMIT");
            return toCaseResponse(current);
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);

        const beforeAssignments = Object.fromEntries(Object.keys(changes).map((field) => [field, currentValues[field]]));
        const afterAssignments = Object.fromEntries(Object.keys(changes).map((field) => [field, changes[field]]));
        const values = [];
        const sets = changedFields.map((field) => {
            values.push(changes[field]);
            const cast = field === "assignedRoleIds" || field === "relatedRoleIds" ? "::text[]" :
                field.endsWith("Ids") ? "::uuid[]" : "";
            return `${columnMap[field]} = $${values.length}${cast}`;
        });
        values.push(caseId, tenantId);
        const updated = (await client.query(
            `UPDATE cases
             SET ${sets.join(", ")}, version = version + 1, updated_at = now()
             WHERE id = $${values.length - 1} AND tenant_id = $${values.length}
             RETURNING ${CASE_COLUMNS}`,
            values
        )).rows[0];
        const response = toCaseResponse(updated);
        await client.query(
            `INSERT INTO case_assignment_history (
                tenant_id, case_id, actor_id, previous_assignments, new_assignments,
                changed_fields, case_version, request_id, trace_id
             ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9)`,
            [tenantId, caseId, actorId, JSON.stringify(beforeAssignments), JSON.stringify(afterAssignments),
                changedFields, updated.version, requestId, traceId]
        );
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'CASE_ASSIGNED', $4, $5::jsonb, $6::jsonb, $7, $8)`,
            [tenantId, caseId, actorId, changedFields, JSON.stringify(toCaseResponse(current)),
                JSON.stringify(response), requestId, traceId]
        );
        const recipients = caseRecipients(updated);
        await enqueueCaseEvent(client, {
             tenantId, actorId, caseId, eventType: "CaseAssigned", requestId, traceId,
             metadata: {
                 caseId,
                 previousAssignee: current.owner_user_id || current.assigned_user_ids?.[0] || null,
                 newAssignee: updated.owner_user_id || updated.assigned_user_ids?.[0] || null,
                 assignedUserIds: updated.assigned_user_ids || [],
                 assignedTeamIds: updated.assigned_team_ids || [],
                 ...recipients
             }
        });
        await client.query("COMMIT");
        return response;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function transitionCase({
    tenantId, caseId, actorId, expectedVersion, targetLifecycleState, reason, requestId, traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);
        if (requiresWorkflowGate(targetLifecycleState) && !current.workflow_id) {
            throw new HttpError(409, "CASE_WORKFLOW_REQUIRED", "Assign a workflow before entering this lifecycle state");
        }
        assertValidTransition(current, targetLifecycleState);
        const updated = (await client.query(
            `UPDATE cases
             SET lifecycle_state = $1, version = version + 1, updated_at = now()
             WHERE tenant_id = $2 AND id = $3
             RETURNING ${CASE_COLUMNS}`,
            [targetLifecycleState, tenantId, caseId]
        )).rows[0];
        const before = toCaseResponse(current);
        const after = toCaseResponse(updated);
        const eventType = "CASE_STATUS_CHANGED";
        await client.query(
            `INSERT INTO case_status_history (
                tenant_id, case_id, actor_id, event_type, from_lifecycle_state,
                to_lifecycle_state, from_status, to_status, reason, case_version,
                request_id, trace_id
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [tenantId, caseId, actorId, eventType, current.lifecycle_state, updated.lifecycle_state,
                before.status, after.status, reason || null, updated.version, requestId, traceId]
        );
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, $4, ARRAY['lifecycleState', 'status'], $5::jsonb, $6::jsonb, $7, $8)`,
            [tenantId, caseId, actorId, eventType, JSON.stringify(before), JSON.stringify(after), requestId, traceId]
        );
        await enqueueCaseEvent(client, {
             tenantId, actorId, caseId, eventType: "CaseStatusChanged", requestId, traceId,
             metadata: {
                 caseId,
                 previousStatus: current.lifecycle_state,
                 newStatus: updated.lifecycle_state,
                 ...caseRecipients(updated)
             }
        });
        if (updated.lifecycle_state === "RESOLVED") {
             await enqueueCaseEvent(client, {
                 tenantId, actorId, caseId, eventType: "CaseResolved", requestId, traceId,
                 metadata: { caseId, ...caseRecipients(updated, true) }
             });
        }
        await client.query("COMMIT");
        return after;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function setCaseBlocked({
    tenantId, caseId, actorId, expectedVersion, blocked, reason, requestId, traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);
        const currentlyBlocked = current.blocked_at !== null;
        if (currentlyBlocked === blocked) {
            throw new HttpError(409, blocked ? "CASE_ALREADY_BLOCKED" : "CASE_NOT_BLOCKED",
                blocked ? "Case is already blocked" : "Case is not blocked");
        }
        if (["REJECTED", "RESOLVED"].includes(current.lifecycle_state)) {
            throw new HttpError(409, "CASE_INVALID_BLOCK_STATE", "Rejected or resolved cases cannot be blocked or unblocked");
        }
        const eventType = blocked ? "CASE_BLOCKED" : "CASE_UNBLOCKED";
        const updated = (await client.query(
            `UPDATE cases
             SET blocked_at = ${blocked ? "now()" : "NULL"},
                 block_reason = $1, version = version + 1, updated_at = now()
             WHERE tenant_id = $2 AND id = $3
             RETURNING ${CASE_COLUMNS}`,
            [blocked ? reason : null, tenantId, caseId]
        )).rows[0];
        const before = toCaseResponse(current);
        const after = toCaseResponse(updated);
        await client.query(
            `INSERT INTO case_status_history (
                tenant_id, case_id, actor_id, event_type, from_lifecycle_state,
                to_lifecycle_state, from_status, to_status, reason, case_version,
                request_id, trace_id
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [tenantId, caseId, actorId, eventType, current.lifecycle_state, updated.lifecycle_state,
                before.status, after.status, reason || null, updated.version, requestId, traceId]
        );
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, $4, ARRAY['status', 'blockReason'], $5::jsonb, $6::jsonb, $7, $8)`,
            [tenantId, caseId, actorId, eventType, JSON.stringify(before), JSON.stringify(after), requestId, traceId]
        );
        await enqueueCaseEvent(client, {
             tenantId, actorId, caseId,
             eventType: blocked ? "CaseBlocked" : "CaseUnblocked",
             requestId, traceId,
             metadata: { caseId, ...caseRecipients(updated) }
        });
        await client.query("COMMIT");
        return after;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function addComment({ tenantId, caseId, actorId, body, parentId, requestId, traceId }) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        if (!selected.rowCount) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);
        if (parentId) {
            const parent = await client.query(
                "SELECT 1 FROM case_comments WHERE tenant_id = $1 AND case_id = $2 AND id = $3",
                [tenantId, caseId, parentId]
            );
            if (!parent.rowCount) throw new HttpError(404, "CASE_COMMENT_PARENT_NOT_FOUND", "Comment parent not found");
        }
        const comment = (await client.query(
            `INSERT INTO case_comments (tenant_id, case_id, author_id, parent_id, body)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, case_id, author_id, parent_id, body, is_edited, created_at`,
            [tenantId, caseId, actorId, parentId, body]
        )).rows[0];
        const response = {
            id: comment.id,
            caseId: comment.case_id,
            authorId: comment.author_id,
            parentId: comment.parent_id,
            body: comment.body,
            isEdited: comment.is_edited,
            createdAt: comment.created_at
        };
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'COMMENT_ADDED', ARRAY['comments'], $4::jsonb, $5, $6)`,
            [tenantId, caseId, actorId, JSON.stringify(response), requestId, traceId]
        );
        await client.query("COMMIT");
        return response;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function listComments({ tenantId, caseId, limit, offset }) {
    const [count, rows] = await Promise.all([
        pool.query("SELECT COUNT(*)::int AS total FROM case_comments WHERE tenant_id = $1 AND case_id = $2", [tenantId, caseId]),
        pool.query(
            `SELECT id, case_id, author_id, parent_id, body, is_edited, created_at
             FROM case_comments WHERE tenant_id = $1 AND case_id = $2
             ORDER BY created_at ASC, id ASC LIMIT $3 OFFSET $4`,
            [tenantId, caseId, limit, offset]
        )
    ]);
    return {
        content: rows.rows.map((row) => ({
            id: row.id,
            caseId: row.case_id,
            authorId: row.author_id,
            parentId: row.parent_id,
            body: row.body,
            isEdited: row.is_edited,
            createdAt: row.created_at
        })),
        totalElements: count.rows[0].total
    };
}

async function listStatusHistory({ tenantId, caseId, limit, offset }) {
    const [count, rows] = await Promise.all([
        pool.query("SELECT COUNT(*)::int AS total FROM case_status_history WHERE tenant_id = $1 AND case_id = $2", [tenantId, caseId]),
        pool.query(
            `SELECT id, case_id, actor_id, event_type, from_lifecycle_state,
                    to_lifecycle_state, from_status, to_status, reason, case_version, created_at
             FROM case_status_history WHERE tenant_id = $1 AND case_id = $2
             ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`,
            [tenantId, caseId, limit, offset]
        )
    ]);
    return {
        content: rows.rows.map((row) => ({
            id: row.id,
            caseId: row.case_id,
            actorId: row.actor_id,
            eventType: row.event_type,
            fromLifecycleState: row.from_lifecycle_state,
            toLifecycleState: row.to_lifecycle_state,
            fromStatus: row.from_status,
            toStatus: row.to_status,
            reason: row.reason,
            caseVersion: row.case_version,
            createdAt: row.created_at
        })),
        totalElements: count.rows[0].total
    };
}

async function listAssignmentHistory({ tenantId, caseId, limit, offset }) {
    const [count, rows] = await Promise.all([
        pool.query("SELECT COUNT(*)::int AS total FROM case_assignment_history WHERE tenant_id = $1 AND case_id = $2", [tenantId, caseId]),
        pool.query(
            `SELECT id, case_id, actor_id, previous_assignments, new_assignments,
                    changed_fields, case_version, request_id, trace_id, created_at
             FROM case_assignment_history WHERE tenant_id = $1 AND case_id = $2
             ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`,
            [tenantId, caseId, limit, offset]
        )
    ]);
    return {
        content: rows.rows.map((row) => ({
            id: row.id,
            caseId: row.case_id,
            actorId: row.actor_id,
            previousAssignments: row.previous_assignments,
            newAssignments: row.new_assignments,
            changedFields: row.changed_fields,
            caseVersion: row.case_version,
            requestId: row.request_id,
            traceId: row.trace_id,
            createdAt: row.created_at
        })),
        totalElements: count.rows[0].total
    };
}

async function beginWorkflowAdvance({
    tenantId, caseId, actorId, expectedVersion, idempotencyKey,
    requestFingerprint, convictionNote, requestId, traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");

        const existing = await client.query(
            `SELECT request_fingerprint, operation_id, state, response_body,
                    expected_version, workflow_id
             FROM case_command_idempotency
             WHERE tenant_id = $1 AND case_id = $2
               AND command_type = 'WORKFLOW_STAGE_ADVANCE' AND idempotency_key = $3`,
            [tenantId, caseId, idempotencyKey]
        );
        if (existing.rowCount) {
            const command = existing.rows[0];
            if (command.request_fingerprint !== requestFingerprint) {
                throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different request");
            }
            await client.query("COMMIT");
            return {
                completed: command.state === "COMPLETED",
                failed: command.state === "FAILED",
                operationId: command.operation_id,
                workflowId: command.workflow_id,
                response: command.response_body
            };
        }
        if (current.version !== expectedVersion) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case has changed since it was read", undefined, {
                currentVersion: current.version
            });
        }
        if (!current.workflow_id) {
            throw new HttpError(409, "CASE_WORKFLOW_REQUIRED", "A workflow must be assigned before its stage can advance");
        }
        await assertNoPendingWorkflowAdvance(client, tenantId, caseId);
        const operationId = randomUUID();
        await client.query(
            `INSERT INTO case_command_idempotency (
                tenant_id, case_id, command_type, idempotency_key,
                request_fingerprint, operation_id, actor_id, expected_version,
                workflow_id, request_body, request_id, trace_id
             ) VALUES ($1, $2, 'WORKFLOW_STAGE_ADVANCE', $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
            [tenantId, caseId, idempotencyKey, requestFingerprint, operationId, actorId,
                expectedVersion, current.workflow_id, JSON.stringify({ convictionNote }), requestId, traceId]
        );
        await client.query("COMMIT");
        return { completed: false, failed: false, operationId, workflowId: current.workflow_id };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function completeWorkflowAdvance({
    tenantId, caseId, idempotencyKey, operationId, workflowResult, requestId, traceId
}) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const commandResult = await client.query(
            `SELECT * FROM case_command_idempotency
             WHERE tenant_id = $1 AND case_id = $2
               AND command_type = 'WORKFLOW_STAGE_ADVANCE' AND idempotency_key = $3
             FOR UPDATE`,
            [tenantId, caseId, idempotencyKey]
        );
        const command = commandResult.rows[0];
        if (!command || command.operation_id !== operationId) {
            throw new HttpError(409, "WORKFLOW_COMMAND_NOT_FOUND", "Workflow advancement command is no longer available");
        }
        if (command.state === "COMPLETED") {
            await client.query("COMMIT");
            return command.response_body;
        }
        if (command.state === "FAILED") {
            throw new HttpError(409, "WORKFLOW_COMMAND_FAILED", "Workflow advancement was already rejected");
        }
        const selected = await client.query(
            `SELECT ${CASE_COLUMNS} FROM cases
             WHERE tenant_id = $1 AND id = $2 AND archived_at IS NULL
             FOR UPDATE`,
            [tenantId, caseId]
        );
        const current = selected.rows[0];
        if (!current) throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
        if (current.version !== command.expected_version) {
            throw new HttpError(409, "CASE_VERSION_CONFLICT", "Case changed while workflow advancement was in progress", undefined, {
                currentVersion: current.version
            });
        }
        const updated = (await client.query(
            `UPDATE cases SET version = version + 1, updated_at = now()
             WHERE tenant_id = $1 AND id = $2 RETURNING ${CASE_COLUMNS}`,
            [tenantId, caseId]
        )).rows[0];
        const response = {
            operationId,
            workflowId: command.workflow_id,
            workflowResult,
            caseVersion: updated.version
        };
        await client.query(
            `INSERT INTO case_history (
                tenant_id, case_id, actor_id, event_type, changed_fields,
                before_snapshot, after_snapshot, request_id, trace_id
             ) VALUES ($1, $2, $3, 'WORKFLOW_STAGE_ADVANCED', ARRAY['workflowStage'],
                       $4::jsonb, $5::jsonb, $6, $7)`,
            [tenantId, caseId, command.actor_id, JSON.stringify(toCaseResponse(current)),
                JSON.stringify(response), requestId || command.request_id, traceId || command.trace_id]
        );
        await client.query(
            `UPDATE case_command_idempotency
             SET state = 'COMPLETED', response_body = $1::jsonb, completed_at = now(),
                 claimed_at = NULL, last_error = NULL
             WHERE tenant_id = $2 AND case_id = $3
               AND command_type = 'WORKFLOW_STAGE_ADVANCE' AND idempotency_key = $4`,
            [JSON.stringify(response), tenantId, caseId, idempotencyKey]
        );
        await client.query("COMMIT");
        return response;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function failWorkflowAdvance({ tenantId, caseId, idempotencyKey, operationId, failure }) {
    const result = await pool.query(
        `UPDATE case_command_idempotency
         SET state = 'FAILED', response_body = $1::jsonb, completed_at = now(),
             claimed_at = NULL, last_error = $6
         WHERE tenant_id = $2 AND case_id = $3
           AND command_type = 'WORKFLOW_STAGE_ADVANCE' AND idempotency_key = $4
           AND operation_id = $5 AND state = 'PENDING'
         RETURNING operation_id`,
        [JSON.stringify(failure), tenantId, caseId, idempotencyKey, operationId, failure.message || failure.code]
    );
    if (!result.rowCount) {
        throw new HttpError(409, "WORKFLOW_COMMAND_NOT_FOUND", "Workflow advancement command is no longer pending");
    }
}

async function claimPendingWorkflowAdvances({ limit = 20 } = {}) {
    const result = await pool.query(
        `WITH candidates AS (
            SELECT tenant_id, case_id, command_type, idempotency_key
              FROM case_command_idempotency
             WHERE command_type = 'WORKFLOW_STAGE_ADVANCE'
               AND state = 'PENDING'
               AND available_at <= now()
               AND (claimed_at IS NULL OR claimed_at < now() - interval '1 minute')
             ORDER BY available_at, created_at
             LIMIT $1
             FOR UPDATE SKIP LOCKED
         )
         UPDATE case_command_idempotency AS commands
            SET claimed_at = now()
           FROM candidates
          WHERE commands.tenant_id = candidates.tenant_id
            AND commands.case_id = candidates.case_id
            AND commands.command_type = candidates.command_type
            AND commands.idempotency_key = candidates.idempotency_key
         RETURNING commands.tenant_id, commands.case_id, commands.idempotency_key,
                   commands.operation_id, commands.actor_id, commands.expected_version,
                   commands.workflow_id, commands.request_body, commands.request_id,
                   commands.trace_id, commands.attempt_count`,
        [limit]
    );
    return result.rows;
}

async function retryWorkflowAdvance({ operationId, error }) {
    const message = String(error && error.message ? error.message : error).slice(0, 2000);
    await pool.query(
        `UPDATE case_command_idempotency
            SET attempt_count = attempt_count + 1,
                available_at = now() + (LEAST(300000, 1000 * power(2, attempt_count + 1))::text || ' milliseconds')::interval,
                claimed_at = NULL,
                last_error = $2
          WHERE operation_id = $1 AND state = 'PENDING'`,
        [operationId, message]
    );
}

async function claimPendingWorkflowInstanceProvisioning({ limit = 20 } = {}) {
    const result = await pool.query(
        "WITH candidates AS (" +
            "SELECT tenant_id, case_id FROM case_workflow_instance_provisioning " +
            "WHERE (state = 'PENDING' AND available_at <= now()) " +
            "OR (state = 'PROCESSING' AND claimed_at < now() - interval '2 minutes') " +
            "ORDER BY available_at, created_at FOR UPDATE SKIP LOCKED LIMIT $1" +
        ") UPDATE case_workflow_instance_provisioning AS commands " +
        "SET state = 'PROCESSING', claimed_at = now() FROM candidates " +
        "WHERE commands.tenant_id = candidates.tenant_id AND commands.case_id = candidates.case_id " +
        "RETURNING commands.*",
        [limit]
    );
    return result.rows;
}

async function completeWorkflowInstanceProvisioning({ tenantId, caseId, instance }) {
    await pool.query(
        "UPDATE case_workflow_instance_provisioning " +
        "SET state = 'COMPLETED', workflow_instance_id = $3, response_body = $4::jsonb, " +
        "completed_at = now(), claimed_at = NULL, last_error = NULL " +
        "WHERE tenant_id = $1 AND case_id = $2 AND state = 'PROCESSING'",
        [tenantId, caseId, instance.workflowInstanceId || instance.id, JSON.stringify(instance)]
    );
}

async function retryWorkflowInstanceProvisioning({ tenantId, caseId, error }) {
    const message = String(error && error.message ? error.message : error).slice(0, 2000);
    await pool.query(
        "UPDATE case_workflow_instance_provisioning " +
        "SET state = 'PENDING', attempt_count = attempt_count + 1, " +
        "available_at = now() + (LEAST(300000, 1000 * power(2, attempt_count + 1))::text || ' milliseconds')::interval, " +
        "claimed_at = NULL, last_error = $3 " +
        "WHERE tenant_id = $1 AND case_id = $2 AND state = 'PROCESSING'",
        [tenantId, caseId, message]
    );
}

async function failWorkflowInstanceProvisioning({ tenantId, caseId, error }) {
    const message = String(error && error.message ? error.message : error).slice(0, 2000);
    await pool.query(
        "UPDATE case_workflow_instance_provisioning " +
        "SET state = 'FAILED', attempt_count = attempt_count + 1, claimed_at = NULL, last_error = $3 " +
        "WHERE tenant_id = $1 AND case_id = $2 AND state = 'PROCESSING'",
        [tenantId, caseId, message]
    );
}

async function getWorkflowInstanceProvisioning({ tenantId, caseId }) {
    const result = await pool.query(
        "SELECT state, workflow_id, workflow_instance_id, last_error, attempt_count, created_at, completed_at " +
        "FROM case_workflow_instance_provisioning WHERE tenant_id = $1 AND case_id = $2",
        [tenantId, caseId]
    );
    return result.rows[0] || null;
}

async function listHistory({ tenantId, caseId, limit, offset }) {
    const [count, rows] = await Promise.all([
        pool.query(
            "SELECT COUNT(*)::int AS total FROM case_history WHERE tenant_id = $1 AND case_id = $2",
            [tenantId, caseId]
        ),
        pool.query(
            `SELECT id, tenant_id, case_id, actor_id, event_type, changed_fields,
                    before_snapshot, after_snapshot, request_id, trace_id, created_at
             FROM case_history
             WHERE tenant_id = $1 AND case_id = $2
             ORDER BY created_at DESC, id DESC
             LIMIT $3 OFFSET $4`,
            [tenantId, caseId, limit, offset]
        )
    ]);
    return {
        content: rows.rows.map(toHistoryResponse),
        totalElements: count.rows[0].total
    };
}

module.exports = {
    findCase,
    countCandidates,
    listCandidateBatch,
    createCase,
    findIdempotentCreate,
    updateCase,
    archiveCase,
    listHistory,
    updateAssignments,
    transitionCase,
    setCaseBlocked,
    addComment,
    listComments,
    listStatusHistory,
    listAssignmentHistory,
    beginWorkflowAdvance,
    completeWorkflowAdvance,
    failWorkflowAdvance,
    claimPendingWorkflowAdvances,
    retryWorkflowAdvance,
    claimPendingWorkflowInstanceProvisioning,
    completeWorkflowInstanceProvisioning,
    retryWorkflowInstanceProvisioning,
    failWorkflowInstanceProvisioning,
    getWorkflowInstanceProvisioning
};
