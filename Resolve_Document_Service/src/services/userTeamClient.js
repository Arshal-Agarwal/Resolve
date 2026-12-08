const { z } = require("zod");
const env = require("../config/env");
const { AppError } = require("../errors/AppError");

const userProfileSchema = z.object({
    id: z.string().uuid(),
    organizationId: z.string().uuid(),
    status: z.string(),
    teamIds: z.array(z.string().uuid()).max(100)
});

async function getCurrentTeamIds({ userId, tenantId, accessToken }) {
    let response;
    try {
        response = await fetch(
            `${env.userTeamServiceUrl}/api/v1/users/${encodeURIComponent(userId)}`,
            {
                headers: { authorization: `Bearer ${accessToken}` },
                signal: AbortSignal.timeout(env.userTeamServiceTimeoutMs)
            }
        );
    } catch (error) {
        throw new AppError(503, "USER_TEAM_SERVICE_UNAVAILABLE", "User and Team data is temporarily unavailable", { cause: error });
    }

    if (response.status === 404) {
        throw new AppError(403, "AUTH_USER_UNAVAILABLE", "The authenticated user profile is unavailable");
    }
    if (!response.ok) {
        const status = response.status >= 500 || response.status === 401 || response.status === 403 ? 503 : 502;
        throw new AppError(status, "USER_TEAM_SERVICE_UNAVAILABLE", "User and Team data could not be verified");
    }

    let body;
    try {
        body = await response.json();
    } catch (error) {
        throw new AppError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team Service returned an invalid profile", { cause: error });
    }

    const parsed = userProfileSchema.safeParse(body);
    if (!parsed.success || parsed.data.id !== userId || parsed.data.organizationId !== tenantId) {
        throw new AppError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team Service returned an invalid profile");
    }
    if (parsed.data.status !== "ACTIVE") {
        throw new AppError(403, "AUTH_USER_INACTIVE", "The authenticated user is not active");
    }
    return parsed.data.teamIds;
}

module.exports = { getCurrentTeamIds };
