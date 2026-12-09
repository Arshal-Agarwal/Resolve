const { z } = require("zod");
const env = require("../config/env");
const { createServiceToken } = require("./serviceToken");
const { HttpError } = require("../errors/HttpError");

const responseSchema = z.object({
    users: z.array(z.object({
        id: z.string().uuid(),
        organizationId: z.string().uuid(),
        status: z.string()
    })),
    teams: z.array(z.object({
        id: z.string().uuid(),
        organizationId: z.string().uuid(),
        status: z.string()
    }))
});

async function resolveAssignmentTargets(organizationId, { userIds = [], teamIds = [] }) {
    const uniqueUserIds = [...new Set(userIds.map((id) => id.toLowerCase()))];
    const uniqueTeamIds = [...new Set(teamIds.map((id) => id.toLowerCase()))];
    if (uniqueUserIds.length === 0 && uniqueTeamIds.length === 0) {
        return;
    }
    let response;
    try {
        response = await fetch(`${env.userTeamServiceUrl}/internal/v1/assignment-targets/resolve`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${await createServiceToken()}`,
                "content-type": "application/json"
            },
            body: JSON.stringify({
                organizationId,
                userIds: uniqueUserIds,
                teamIds: uniqueTeamIds
            }),
            signal: AbortSignal.timeout(env.userTeamServiceTimeoutMs)
        });
    } catch (error) {
        throw new HttpError(503, "USER_TEAM_UNAVAILABLE", "User and Team service is temporarily unavailable", undefined, { cause: error });
    }
    let body;
    try {
        body = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team service returned an invalid response", undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, "USER_TEAM_UNAVAILABLE", "User and Team service is temporarily unavailable");
        }
        throw new HttpError(400, "WORKFLOW_ASSIGNMENT_TARGET_INVALID", "Assignment target is not an active member of this organization");
    }
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) {
        throw new HttpError(502, "USER_TEAM_INVALID_RESPONSE", "User and Team service returned an invalid assignment response");
    }
    const users = new Map(parsed.data.users.map((user) => [user.id.toLowerCase(), user]));
    const teams = new Map(parsed.data.teams.map((team) => [team.id.toLowerCase(), team]));
    if (uniqueUserIds.some((id) => {
        const user = users.get(id);
        return !user ||
            user.organizationId.toLowerCase() !== organizationId.toLowerCase() ||
            user.status !== "ACTIVE";
    }) || uniqueTeamIds.some((id) => {
        const team = teams.get(id);
        return !team ||
            team.organizationId.toLowerCase() !== organizationId.toLowerCase() ||
            team.status !== "ACTIVE";
    })) {
        throw new HttpError(400, "WORKFLOW_ASSIGNMENT_TARGET_INVALID", "Assignment target is not an active member of this organization");
    }
}

module.exports = { resolveAssignmentTargets };
