const { z } = require("zod");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");

const permissionSchema = z.object({
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
    permissions: z.array(z.string())
});

async function getUserPermissions(accessToken, userId, organizationId) {
    let response;
    try {
        response = await fetch(
            `${env.rbacServiceUrl}/api/v1/rbac/users/${encodeURIComponent(userId)}/permissions`,
            {
                headers: { authorization: `Bearer ${accessToken}` },
                signal: AbortSignal.timeout(env.rbacServiceTimeoutMs)
            }
        );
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
        if (response.status === 401) {
            throw new HttpError(401, "AUTH_INVALID_TOKEN", "Authentication token is no longer valid");
        }
        if (response.status >= 500) {
            throw new HttpError(503, "RBAC_UNAVAILABLE", "Authorization service is temporarily unavailable");
        }
        const remote = payload && (payload.error || payload);
        throw new HttpError(response.status, remote && remote.code || "RBAC_REQUEST_FAILED",
            remote && remote.message || "Authorization service rejected the request");
    }
    const parsed = permissionSchema.safeParse(payload);
    if (!parsed.success ||
        parsed.data.userId.toLowerCase() !== userId.toLowerCase() ||
        parsed.data.organizationId.toLowerCase() !== organizationId.toLowerCase()) {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid permission response");
    }
    return parsed.data.permissions;
}

async function checkRecordAccess({ permission, teamIds, recordChain, accessToken }) {
    let response;
    try {
        response = await fetch(`${env.rbacServiceUrl}/internal/v1/authz/record-check`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${accessToken}`,
                "x-internal-service-token": env.internalServiceToken,
                "content-type": "application/json"
            },
            body: JSON.stringify({ permission, teamIds, recordChain }),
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
            throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid record decision", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, "RBAC_UNAVAILABLE", "Authorization service is temporarily unavailable");
        }
        throw new HttpError(502, "RBAC_REQUEST_FAILED", "Authorization service rejected the record decision");
    }
    if (!payload || typeof payload.allowed !== "boolean") {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid record decision");
    }
    return payload.allowed;
}

module.exports = { getUserPermissions, checkRecordAccess };
