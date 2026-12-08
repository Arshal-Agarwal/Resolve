const { z } = require("zod");
const env = require("../config/env");
const { createServiceToken } = require("./serviceToken");
const { HttpError } = require("../errors/HttpError");

const userTeamResponse = z.object({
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
const roleResponse = z.object({
    roles: z.array(z.object({
        reference: z.string(),
        id: z.string().uuid().nullable()
    }))
});

async function postJson(url, body, token, timeoutMs, code, label) {
    let response;
    try {
        response = await fetch(url, {
            method: "POST",
            headers: {
                authorization: `Bearer ${token}`,
                "content-type": "application/json"
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs)
        });
    } catch (error) {
        throw new HttpError(503, code, `${label} is temporarily unavailable`, undefined, { cause: error });
    }

    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        if (response.ok) {
            throw new HttpError(502, `${code}_INVALID_RESPONSE`, `${label} returned an invalid response`, undefined, { cause: error });
        }
    }
    if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
            throw new HttpError(503, code, `${label} is temporarily unavailable`);
        }
        throw new HttpError(502, `${code}_REQUEST_FAILED`, `${label} rejected assignment validation`);
    }
    return payload;
}

async function resolveAssignmentTargets(organizationId, caseData) {
    const userIds = [...new Set([
        caseData.ownerUserId,
        ...(caseData.assignedUserIds || []),
        ...(caseData.relatedUserIds || [])
    ].filter(Boolean))];
    const teamIds = [...new Set(caseData.assignedTeamIds || [])];
    const roleReferences = [...new Set([
        ...(caseData.assignedRoleIds || []),
        ...(caseData.relatedRoleIds || [])
    ])];

    if (userIds.length === 0 && teamIds.length === 0 && roleReferences.length === 0) {
        return caseData;
    }

    const token = await createServiceToken();
    const [userTeamBody, roleBody] = await Promise.all([
        postJson(
            `${env.userTeamServiceUrl}/internal/v1/assignment-targets/resolve`,
            { organizationId, userIds, teamIds },
            token,
            env.userTeamServiceTimeoutMs,
            "USER_TEAM_UNAVAILABLE",
            "User and Team service"
        ),
        roleReferences.length === 0
            ? Promise.resolve({ roles: [] })
            : postJson(
                `${env.rbacServiceUrl}/internal/v1/assignment-targets/roles/resolve`,
                { organizationId, roleReferences },
                token,
                env.rbacServiceTimeoutMs,
                "RBAC_UNAVAILABLE",
                "Authorization service"
            )
    ]);

    const parsedUserTeam = userTeamResponse.safeParse(userTeamBody);
    const parsedRoles = roleResponse.safeParse(roleBody);
    if (!parsedUserTeam.success || !parsedRoles.success) {
        throw new HttpError(502, "ASSIGNMENT_TARGET_INVALID_RESPONSE", "Assignment services returned invalid target data");
    }

    const users = new Map(parsedUserTeam.data.users.map((user) => [user.id, user]));
    const teams = new Map(parsedUserTeam.data.teams.map((team) => [team.id, team]));
    if (userIds.some((id) => !users.has(id) || users.get(id).organizationId !== organizationId || users.get(id).status !== "ACTIVE")) {
        throw new HttpError(400, "CASE_ASSIGNMENT_TARGET_INVALID", "All referenced users must be active members of this organization");
    }
    if (teamIds.some((id) => !teams.has(id) || teams.get(id).organizationId !== organizationId || teams.get(id).status !== "ACTIVE")) {
        throw new HttpError(400, "CASE_ASSIGNMENT_TARGET_INVALID", "All referenced teams must be active members of this organization");
    }

    const resolvedRoles = new Map(parsedRoles.data.roles.map((role) => [role.reference, role.id]));
    if (roleReferences.some((reference) => !resolvedRoles.get(reference))) {
        throw new HttpError(400, "CASE_ASSIGNMENT_TARGET_INVALID", "All referenced roles must exist in this organization");
    }
    const resolveRoles = (references = []) => [
        ...new Set(references.map((reference) => resolvedRoles.get(reference)))
    ];
    return {
        ...caseData,
        assignedRoleIds: resolveRoles(caseData.assignedRoleIds),
        relatedRoleIds: resolveRoles(caseData.relatedRoleIds)
    };
}

module.exports = { resolveAssignmentTargets };
