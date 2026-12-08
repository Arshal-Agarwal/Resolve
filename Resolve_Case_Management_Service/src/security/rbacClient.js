const { z } = require("zod");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");

const permissionResponseSchema = z.object({
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
    permissions: z.array(z.string())
});

async function request(path, accessToken, { method = "GET", body, internal = false } = {}) {
    let response;
    try {
        response = await fetch(`${env.rbacServiceUrl}${path}`, {
            method,
            headers: {
                authorization: `Bearer ${accessToken}`,
                ...(body ? { "content-type": "application/json" } : {}),
                ...(internal ? { "x-internal-service-token": env.internalServiceToken } : {})
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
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
        if (response.status === 401) {
            throw new HttpError(401, "AUTH_INVALID_TOKEN", "Authentication token is no longer valid");
        }
        if (response.status >= 500) {
            throw new HttpError(503, "RBAC_UNAVAILABLE", "Authorization service is temporarily unavailable");
        }
        const remoteError = payload && (payload.error || payload);
        throw new HttpError(
            response.status,
            remoteError && remoteError.code ? remoteError.code : "RBAC_REQUEST_FAILED",
            remoteError && remoteError.message ? remoteError.message : "Authorization service rejected the request"
        );
    }
    return payload;
}

async function getUserPermissions(accessToken, userId, organizationId) {
    const result = await request(
        `/api/v1/rbac/users/${encodeURIComponent(userId)}/permissions`,
        accessToken
    );
    const parsed = permissionResponseSchema.safeParse(result);
    if (!parsed.success ||
        parsed.data.userId !== userId ||
        parsed.data.organizationId !== organizationId) {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid permission response");
    }
    return parsed.data.permissions;
}

async function checkRecordAccess({ permission, teamIds, recordChain, accessToken }) {
    const result = await request("/internal/v1/authz/record-check", accessToken, {
        method: "POST",
        body: { permission, teamIds, recordChain },
        internal: true
    });
    if (!result || typeof result.allowed !== "boolean") {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned an invalid record decision");
    }
    return result.allowed;
}

async function checkRecordAccessBulk({ checks, teamIds, accessToken }) {
    const result = await request("/internal/v1/authz/record-check-bulk", accessToken, {
        method: "POST",
        body: { checks, teamIds },
        internal: true
    });
    if (!result ||
        !Array.isArray(result.results) ||
        result.results.length !== checks.length ||
        result.results.some((decision) => typeof decision !== "boolean")) {
        throw new HttpError(502, "RBAC_INVALID_RESPONSE", "Authorization service returned invalid bulk record decisions");
    }
    return result.results;
}

module.exports = { getUserPermissions, checkRecordAccess, checkRecordAccessBulk };
