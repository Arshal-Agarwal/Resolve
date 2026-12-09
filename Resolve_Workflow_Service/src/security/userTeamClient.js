const { z } = require("zod");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");

const profileSchema = z.object({
    id: z.string().uuid(),
    organizationId: z.string().uuid(),
    status: z.string(),
    teamIds: z.array(z.string().uuid()).max(100)
});

async function getCurrentTeamIds({ userId, organizationId, accessToken }) {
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
        throw new HttpError(503, "USER_TEAM_UNAVAILABLE", "User and Team service is temporarily unavailable", undefined, { cause: error });
    }
    if (response.status === 404) {
        throw new HttpError(403, "AUTH_USER_UNAVAILABLE", "Authenticated user profile is unavailable");
    }
    if (!response.ok) {
        const status = response.status >= 500 || response.status === 401 || response.status === 403 ? 503 : 502;
        throw new HttpError(status, "USER_TEAM_UNAVAILABLE", "User and Team data could not be verified");
    }
    let body;
    try {
        body = await response.json();
    } catch (error) {
        throw new HttpError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team service returned an invalid profile", undefined, { cause: error });
    }
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success ||
        parsed.data.id.toLowerCase() !== userId.toLowerCase() ||
        parsed.data.organizationId.toLowerCase() !== organizationId.toLowerCase()) {
        throw new HttpError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team service returned an invalid profile");
    }
    if (parsed.data.status !== "ACTIVE") {
        throw new HttpError(403, "AUTH_USER_INACTIVE", "Authenticated user is not active");
    }
    return parsed.data.teamIds;
}

module.exports = { getCurrentTeamIds };
