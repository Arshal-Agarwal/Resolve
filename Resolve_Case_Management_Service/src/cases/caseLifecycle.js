const { HttpError } = require("../errors/HttpError");

const transitions = {
    OPEN: new Set(["ASSIGNED"]),
    ASSIGNED: new Set(["INVESTIGATION"]),
    INVESTIGATION: new Set(["REVIEW"]),
    REVIEW: new Set(["APPROVED", "REJECTED"]),
    APPROVED: new Set(["RESOLVED", "REOPENED"]),
    REJECTED: new Set(["RESOLVED", "REOPENED"]),
    REOPENED: new Set(["ASSIGNED"]),
    RESOLVED: new Set()
};

function isAssigned(record) {
    return record.assigned_user_ids.length > 0 ||
        record.assigned_team_ids.length > 0 ||
        record.assigned_role_ids.length > 0;
}

function assertValidTransition(record, targetLifecycleState) {
    if (record.blocked_at) {
        throw new HttpError(409, "CASE_BLOCKED", "Unblock the case before changing its lifecycle state", undefined, {
            currentVersion: record.version,
            currentState: record.lifecycle_state
        });
    }
    if (!transitions[record.lifecycle_state]?.has(targetLifecycleState)) {
        throw new HttpError(409, "CASE_INVALID_TRANSITION", "The requested case lifecycle transition is not allowed", undefined, {
            currentVersion: record.version,
            currentState: record.lifecycle_state
        });
    }
    if (targetLifecycleState === "ASSIGNED" && !isAssigned(record)) {
        throw new HttpError(409, "CASE_ASSIGNMENT_REQUIRED", "Assign the case to a user, team, or role before moving it to ASSIGNED");
    }
}

function transitionPermission(targetLifecycleState) {
    if (targetLifecycleState === "ASSIGNED") {
        return "CASE_ASSIGN";
    }
    if (targetLifecycleState === "REOPENED") {
        return "CASE_REOPEN";
    }
    if (targetLifecycleState === "APPROVED") {
        return "APPROVAL_APPROVE";
    }
    if (targetLifecycleState === "REJECTED") {
        return "APPROVAL_REJECT";
    }
    return "CASE_UPDATE";
}

function requiresWorkflowGate(targetLifecycleState) {
    return ["REVIEW", "APPROVED", "REJECTED", "RESOLVED"].includes(targetLifecycleState);
}

module.exports = {
    transitions,
    isAssigned,
    assertValidTransition,
    transitionPermission,
    requiresWorkflowGate
};
