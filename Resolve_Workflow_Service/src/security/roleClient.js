const { z } = require("zod");
const env = require("../config/env");
const { createServiceToken } = require("./serviceToken");
const { HttpError } = require("../errors/HttpError");

const resolvedRolesSchema = z.object({
    roles: z.array(z.object({
        reference: z.string(),
        id: z.string().uuid().nullable(),
        organizationId: z.string().uuid().nullable().optional()
    }))
});

async function post(path, body) {
    let response;
    try {
        response = await fetch(`${env.rbacServiceUrl}/internal/v1/assignment-targets/${path}`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${await createServiceToken()}`,
                "content-type": "application/json"
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(env.rbacServiceTimeoutMs)
        });
    } catch (error) {
        throw new HttpError(503, "RBAC_UNAVAILABLE", "Authorization service is temporarily unavailable", undefined, { cause: error });
    }
    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid response", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, "RBAC_UNAVAILABLE", "Authorization service is temporarily unavailable");
        }
        throw new HttpError(400, "WORKFLOW_APPROVER_INVALID", "Approval role is not available in this organization");
    }
    return payload;
}

async function resolveRoleReferences(organizationId, references) {
    const uniqueReferences = [...new Set(references.map((reference) => reference.trim()))];
    if (uniqueReferences.length === 0) {
        return new Map();
    }
    const payload = await post("roles/resolve", {
        organizationId,
        roleReferences: uniqueReferences
    });
    const parsed = resolvedRolesSchema.safeParse(payload);
    if (!parsed.success || parsed.data.roles.length !== uniqueReferences.length) {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned invalid role data");
    }
    const resolved = new Map();
    for (const role of parsed.data.roles) {
        if (!role.id ||
            (role.organizationId &&
                role.organizationId.toLowerCase() !== organizationId.toLowerCase())) {
            throw new HttpError(400, "WORKFLOW_APPROVER_INVALID", "Approval role is not available in this organization");
        }
        resolved.set(role.reference.toLowerCase(), role.id.toLowerCase());
    }
    return resolved;
}

async function isUserAssignedToRole({ organizationId, userId, roleId }) {
    const payload = await post("roles/check", { organizationId, userId, roleId });
    if (!payload || typeof payload.organizationId !== "string" ||
        typeof payload.userId !== "string" || typeof payload.roleId !== "string" ||
        payload.organizationId.toLowerCase() !== organizationId.toLowerCase() ||
        payload.userId.toLowerCase() !== userId.toLowerCase() ||
        payload.roleId.toLowerCase() !== roleId.toLowerCase() ||
        typeof payload.assigned !== "boolean") {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned invalid role membership data");
    }
    return payload.assigned;
}

async function isOrganizationAdmin({ organizationId, userId }) {
    const roles = await resolveRoleReferences(organizationId, ["ORG_ADMIN"]);
    const roleId = roles.get("org_admin");
    if (!roleId) {
        return false;
    }
    return isUserAssignedToRole({ organizationId, userId, roleId });
}

module.exports = { resolveRoleReferences, isUserAssignedToRole, isOrganizationAdmin };
