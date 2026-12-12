const { z } = require("zod");
const env = require("../config/env");
const { AppError } = require("../errors/AppError");

const resourceSchema = z.object({
    resourceType: z.enum(["case_task", "workflow_task", "workflow", "approval"]),
    resourceId: z.string().uuid(),
    organizationId: z.string().uuid(),
    caseId: z.string().uuid().nullable(),
    assigneeUserId: z.string().uuid().nullable().optional(),
    organizationAdmin: z.boolean().optional(),
    caseAssignee: z.boolean().optional(),
    approvalSubmittable: z.boolean().optional()
}).strict().superRefine((resource, context) => {
    if (resource.resourceType === "workflow" && resource.caseId !== null) {
        context.addIssue({ code: "custom", path: ["caseId"], message: "workflow definitions do not have a parent case" });
    }
    const workflowTemplateTask =
        resource.resourceType === "workflow_task" && resource.caseId === null;
    if (resource.resourceType !== "workflow" && !workflowTemplateTask && resource.caseId === null) {
        context.addIssue({ code: "custom", path: ["caseId"], message: "runtime resources must have a parent case" });
    }
});

async function getDocumentResource({ resourceType, resourceId, tenantId, userId, accessToken }) {
    let response;
    try {
        const query = new URLSearchParams({ organizationId: tenantId });
        if (userId) query.set("userId", userId);
        const headers = { "x-internal-service-token": env.internalServiceToken };
        if (resourceType === "approval" && userId && accessToken) {
            headers["x-actor-access-token"] = accessToken;
        }
        response = await fetch(
            `${env.workflowServiceUrl}/internal/v1/document-resources/${encodeURIComponent(resourceType)}/${encodeURIComponent(resourceId)}?${query}`,
            {
                headers,
                signal: AbortSignal.timeout(env.workflowServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new AppError(503, "WORKFLOW_SERVICE_UNAVAILABLE", "Workflow resource validation is temporarily unavailable", { cause: error });
    }

    if (response.status === 404) return null;
    if (!response.ok) {
        const status = response.status >= 500 ? 503 : 502;
        throw new AppError(status, "WORKFLOW_SERVICE_UNAVAILABLE", "Workflow resource validation could not be completed");
    }

    let body;
    try {
        body = await response.json();
    } catch (error) {
        throw new AppError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow Service returned an invalid document resource", { cause: error });
    }
    const parsed = resourceSchema.safeParse(body);
    if (!parsed.success ||
        parsed.data.resourceType !== resourceType ||
        parsed.data.resourceId.toLowerCase() !== resourceId.toLowerCase() ||
        parsed.data.organizationId.toLowerCase() !== tenantId.toLowerCase()) {
        throw new AppError(502, "WORKFLOW_INVALID_RESPONSE", "Workflow Service returned an invalid document resource");
    }
    return parsed.data;
}

module.exports = { getDocumentResource };
