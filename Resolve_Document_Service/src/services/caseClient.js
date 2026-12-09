const { z } = require("zod");
const env = require("../config/env");
const { AppError } = require("../errors/AppError");

const caseAuthorizationContextSchema = z.object({
    resourceType: z.literal("case"),
    resourceId: z.string().uuid(),
    organizationId: z.string().uuid(),
    workflowId: z.string().uuid().nullable().optional(),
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
        throw new AppError(503, "CASE_SERVICE_UNAVAILABLE", "Case authorization is temporarily unavailable", { cause: error });
    }

    if (response.status === 404) {
        return null;
    }
    if (!response.ok) {
        const status = response.status >= 500 ? 503 : 502;
        throw new AppError(status, "CASE_SERVICE_UNAVAILABLE", "Case authorization could not be completed");
    }

    let body;
    try {
        body = await response.json();
    } catch (error) {
        throw new AppError(502, "CASE_SERVICE_INVALID_RESPONSE", "Case Service returned an invalid authorization context", { cause: error });
    }

    const parsed = caseAuthorizationContextSchema.safeParse(body);
    if (!parsed.success || parsed.data.resourceId.toLowerCase() !== caseId.toLowerCase()) {
        throw new AppError(502, "CASE_SERVICE_INVALID_RESPONSE", "Case Service returned an invalid authorization context");
    }
    return parsed.data;
}

module.exports = { getCaseAuthorizationContext };