const env = require("../config/env");
const { AppError } = require("../errors/AppError");

async function postJson(path, body, accessToken) {
    let response;
    try {
        response = await fetch(`${env.rbacServiceUrl}${path}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-internal-service-token": env.internalServiceToken,
                authorization: `Bearer ${accessToken}`
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(env.rbacServiceTimeoutMs)
        });
    } catch (error) {
        throw new AppError(503, "RBAC_SERVICE_UNAVAILABLE", "RBAC authorization is temporarily unavailable", { cause: error });
    }

    if (!response.ok) {
        const status = response.status >= 500 ? 503 : 502;
        throw new AppError(status, "RBAC_SERVICE_UNAVAILABLE", "RBAC authorization could not be completed");
    }

    let result;
    try {
        result = await response.json();
    } catch (error) {
        throw new AppError(502, "RBAC_INVALID_RESPONSE", "RBAC returned an invalid authorization response", { cause: error });
    }
    if (!result || typeof result.allowed !== "boolean") {
        throw new AppError(502, "RBAC_INVALID_RESPONSE", "RBAC returned an invalid authorization response");
    }
    return result.allowed;
}

async function checkPermission({ userId, tenantId, permission, accessToken }) {
    return postJson(
        "/internal/v1/authz/check",
        { userId, organizationId: tenantId, permission },
        accessToken
    );
}

async function checkRecordAccess({ permission, teamIds, recordChain, accessToken }) {
    return postJson(
        "/internal/v1/authz/record-check",
        { permission, teamIds, recordChain },
        accessToken
    );
}

module.exports = { checkPermission, checkRecordAccess };