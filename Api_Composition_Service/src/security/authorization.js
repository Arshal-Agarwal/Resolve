const { ApiError } = require("../errors");

function createAuthorization({ config, httpClient }) {
    return {
        async requirePermission({ userId, organizationId, permission }) {
            const result = await httpClient.postJson(
                `${config.rbacServiceUrl}/internal/v1/authz/check`,
                { userId, organizationId, permission },
                { headers: { "x-internal-service-token": config.INTERNAL_SERVICE_TOKEN } }
            );
            if (!result || typeof result.allowed !== "boolean") {
                throw new ApiError(502, "AUTHZ_INVALID_RESPONSE", "Authorization service returned an invalid response");
            }
            if (!result.allowed) {
                throw new ApiError(403, "FORBIDDEN", "You do not have permission to access this resource");
            }
        }
    };
}

module.exports = { createAuthorization };
