function toCaseResponse(row) {
    return {
        id: row.id,
        ref: row.case_ref,
        title: row.title,
        summary: row.summary,
        organizationId: row.tenant_id,
        createdBy: row.created_by,
        ownerUserId: row.owner_user_id,
        owner: row.owner_user_id,
        assignedUserId: row.assigned_user_ids[0] || null,
        assignedUserIds: row.assigned_user_ids,
        assignedTeamId: row.assigned_team_ids[0] || null,
        assignedTeamIds: row.assigned_team_ids,
        assignedRoleId: row.assigned_role_ids[0] || null,
        assignedRoleIds: row.assigned_role_ids,
        relatedUserIds: row.related_user_ids,
        relatedRoleIds: row.related_role_ids,
        workflowId: row.workflow_id,
        lifecycleState: row.lifecycle_state,
        status: toUiStatus(row),
        blockedAt: row.blocked_at,
        blockReason: row.block_reason,
        priority: row.priority.toLowerCase(),
        version: row.version,
        archivedAt: row.archived_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

function toUiStatus(row) {
    if (row.lifecycle_state === "RESOLVED") {
        return "resolved";
    }
    if (row.lifecycle_state === "REJECTED" || row.blocked_at !== null) {
        return "blocked";
    }
    if (row.lifecycle_state === "REVIEW" || row.lifecycle_state === "APPROVED") {
        return "in_review";
    }
    return "open";
}

function toAuthorizationSnapshot(row) {
    return {
        resourceType: "case",
        resourceId: row.id,
        organizationId: row.tenant_id,
        creatorUserId: row.created_by,
        ownerUserId: row.owner_user_id,
        assignedUserIds: row.assigned_user_ids,
        assignedTeamIds: row.assigned_team_ids,
        assignedRoleIds: row.assigned_role_ids,
        relatedUserIds: row.related_user_ids,
        relatedRoleIds: row.related_role_ids
    };
}

function toCaseIntegrationContext(row) {
    return {
        ...toAuthorizationSnapshot(row),
        workflowId: row.workflow_id
    };
}

function toHistoryResponse(row) {
    return {
        id: row.id,
        caseId: row.case_id,
        organizationId: row.tenant_id,
        actorId: row.actor_id,
        eventType: row.event_type,
        changedFields: row.changed_fields,
        before: row.before_snapshot,
        after: row.after_snapshot,
        requestId: row.request_id,
        traceId: row.trace_id,
        createdAt: row.created_at
    };
}

module.exports = {
    toCaseResponse,
    toUiStatus,
    toAuthorizationSnapshot,
    toCaseIntegrationContext,
    toHistoryResponse
};
