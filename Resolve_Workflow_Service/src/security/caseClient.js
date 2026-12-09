const { z } = require("zod");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");
const rbacClient = require("./rbacClient");
const userTeamClient = require("./userTeamClient");

const contextSchema = z.object({
    resourceType: z.literal("case"),
    resourceId: z.string().uuid(),
    organizationId: z.string().uuid(),
    workflowId: z.string().uuid().nullable(),
    creatorUserId: z.string().uuid(),
    ownerUserId: z.string().uuid().nullable(),
    assignedUserIds: z.array(z.string().uuid()).max(100),
    assignedTeamIds: z.array(z.string().uuid()).max(100),
    assignedRoleIds: z.array(z.string().min(1)).max(100),
    relatedUserIds: z.array(z.string().uuid()).max(100),
    relatedRoleIds: z.array(z.string().min(1)).max(100)
}).strict();

async function getCaseAuthorizationContext({ caseId, accessToken }) {
    let response;
    try {
        response = await fetch(
            `${env.caseManagementServiceUrl}/internal/v1/cases/${encodeURIComponent(caseId)}/authorization-context`,
            {
                headers: {
                    authorization: `Bearer ${accessToken}`,
                    "x-internal-service-token": env.internalServiceToken
                },
                signal: AbortSignal.timeout(env.caseServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new HttpError(503, "CASE_SERVICE_UNAVAILABLE", "Case authorization is temporarily unavailable", undefined, { cause: error });
    }
    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        throw new HttpError(
            response.status >= 500 ? 503 : 502,
            "CASE_SERVICE_UNAVAILABLE",
            "Case authorization could not be completed"
        );
    }
    let body;
    try {
        body = await response.json();
    } catch (error) {
        throw new HttpError(502, "CASE_SERVICE_INVALID_RESPONSE", "Case Service returned an invalid authorization context", undefined, { cause: error });
    }
    const parsed = contextSchema.safeParse(body);
    if (!parsed.success || parsed.data.resourceId.toLowerCase() !== caseId.toLowerCase()) {
        throw new HttpError(502, "CASE_SERVICE_INVALID_RESPONSE", "Case Service returned an invalid authorization context");
    }
    return parsed.data;
}

async function authorizeCase(req, caseId, permission) {
    const context = await getCaseAuthorizationContext({ caseId, accessToken: req.accessToken });
    if (!context ||
        context.organizationId.toLowerCase() !== req.organizationId.toLowerCase()) {
        throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
    }
    const teamIds = await userTeamClient.getCurrentTeamIds({
        userId: req.userId,
        organizationId: req.organizationId,
        accessToken: req.accessToken
    });
    const recordContext = { ...context };
    delete recordContext.workflowId;
    const allowed = await rbacClient.checkRecordAccess({
        permission,
        teamIds,
        recordChain: [recordContext],
        accessToken: req.accessToken
    });
    if (!allowed) {
        throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
    }
    return context;
}

module.exports = { getCaseAuthorizationContext, authorizeCase };
