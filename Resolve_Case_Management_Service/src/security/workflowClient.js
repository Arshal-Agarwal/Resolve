const { z } = require("zod");
const env = require("../config/env");
const { createServiceToken } = require("./serviceToken");
const { HttpError } = require("../errors/HttpError");

const responseSchema = z.object({
    workflowInstanceId: z.string().min(1).max(128),
    stageId: z.string().min(1).max(128),
    stageName: z.string().min(1).max(255),
    advancedAt: z.string().datetime()
}).strict();
const eligibilityResponseSchema = z.object({ eligible: z.literal(true) }).strict();

async function assertLifecycleTransitionEligible({
    caseId, workflowId, organizationId, targetLifecycleState
}) {
    if (!env.workflowServiceUrl) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is not configured");
    }

    let response;
    try {
        response = await fetch(
            `${env.workflowServiceUrl}/internal/v1/cases/${encodeURIComponent(caseId)}/lifecycle-eligibility`,
            {
                method: "POST",
                headers: {
                    authorization: `Bearer ${await createServiceToken()}`,
                    "content-type": "application/json"
                },
                body: JSON.stringify({ caseId, workflowId, organizationId, targetLifecycleState }),
                signal: AbortSignal.timeout(env.workflowServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is temporarily unavailable", undefined, { cause: error });
    }

    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid response", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is temporarily unavailable");
        }
        const code = typeof payload?.code === "string" ? payload.code : "WORKFLOW_LIFECYCLE_GATE_REJECTED";
        const message = typeof payload?.message === "string"
            ? payload.message
            : "Workflow service rejected the lifecycle transition";
        throw new HttpError(response.status === 409 ? 409 : 422, code, message, payload?.errors);
    }
    if (!eligibilityResponseSchema.safeParse(payload).success) {
        throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid eligibility response");
    }
}

async function advanceWorkflowStage({
    operationId, workflowId, caseId, organizationId, actorId,
    expectedVersion, convictionNote, idempotencyKey
}) {
    if (!env.workflowServiceUrl) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is not configured");
    }

    let response;
    try {
        response = await fetch(
            `${env.workflowServiceUrl}/internal/v1/cases/${encodeURIComponent(caseId)}/stage-advance`,
            {
                method: "POST",
                headers: {
                    authorization: `Bearer ${await createServiceToken()}`,
                    "content-type": "application/json",
                    "idempotency-key": idempotencyKey
                },
                body: JSON.stringify({
                    operationId,
                    workflowId,
                    caseId,
                    organizationId,
                    requestedBy: actorId,
                    expectedCaseVersion: expectedVersion,
                    convictionNote
                }),
                signal: AbortSignal.timeout(env.workflowServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is temporarily unavailable", undefined, { cause: error });
    }

    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid response", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is temporarily unavailable");
        }
        throw new HttpError(
            response.status === 409 ? 409 : 422,
            "WORKFLOW_STAGE_ADVANCE_REJECTED",
            "Workflow service rejected the stage advancement"
        );
    }
    const parsed = responseSchema.safeParse(payload);
    if (!parsed.success) {
        throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid stage advancement result");
    }
    return parsed.data;
}

async function createWorkflowInstance({
    tenantId, caseId, workflowId, actorId, approvalReasons, idempotencyKey, requestId, traceId
}) {
    if (!env.workflowServiceUrl) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is not configured");
    }
    let response;
    try {
        response = await fetch(
            env.workflowServiceUrl + "/internal/v1/cases/" + encodeURIComponent(caseId) + "/workflow-instance",
            {
                method: "POST",
                headers: {
                    authorization: "Bearer " + await createServiceToken(),
                    "content-type": "application/json",
                    "idempotency-key": idempotencyKey
                },
                body: JSON.stringify({
                    organizationId: tenantId,
                    caseId,
                    workflowId,
                    requestedBy: actorId,
                    approvalReasons: approvalReasons || {},
                    requestId,
                    traceId
                }),
                signal: AbortSignal.timeout(env.workflowServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new HttpError(503, "WORKFLOW_UNAVAILABLE", "Workflow service is temporarily unavailable", undefined, { cause: error });
    }
    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid instance response", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        const unavailable = response.status >= 500 || response.status === 401 || response.status === 403;
        throw new HttpError(unavailable ? 503 : response.status,
            unavailable ? "WORKFLOW_UNAVAILABLE" : (payload && payload.code) || "WORKFLOW_INSTANCE_REJECTED",
            (payload && payload.message) || "Workflow service rejected instance creation");
    }
    if (!payload || typeof payload !== "object" || typeof (payload.workflowInstanceId || payload.id) !== "string") {
        throw new HttpError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow service returned an invalid instance response");
    }
    return payload;
}

module.exports = { advanceWorkflowStage, assertLifecycleTransitionEligible, createWorkflowInstance };
