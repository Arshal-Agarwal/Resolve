const { SignJWT } = require("jose");

function unique(values) {
    return [...new Set(values.filter((value) => typeof value === "string" && value.length > 0))];
}

function createRecipientResolver(config, fetcher = fetch) {
    async function serviceToken() {
        const key = new TextEncoder().encode(config.INTERNAL_JWT_SECRET);
        return new SignJWT({ service: "notification-service", type: "service" })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuer(config.INTERNAL_JWT_ISSUER)
            .setIssuedAt()
            .setExpirationTime("60s")
            .sign(key);
    }

    async function lookupTeamMembers(organizationId, teamId) {
        const token = await serviceToken();
        const url = `${config.USER_TEAM_SERVICE_URL}/internal/v1/teams/${encodeURIComponent(teamId)}/member-ids?organizationId=${encodeURIComponent(organizationId)}`;
        const response = await fetcher(url, {
            headers: { authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(config.INTERNAL_TIMEOUT_MS)
        });
        if (!response.ok) throw new Error(`User & Team recipient lookup failed with status ${response.status}`);
        const body = await response.json();
        if (!Array.isArray(body.userIds) || body.userIds.some((id) => typeof id !== "string")) {
            throw new Error("User & Team Service returned invalid recipient data");
        }
        return body.userIds;
    }

    async function lookupRoleMembers(organizationId, roleId) {
        const response = await fetcher(`${config.RBAC_SERVICE_URL}/internal/v1/authz/role-members`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Internal-Service-Token": config.INTERNAL_SERVICE_TOKEN
            },
            body: JSON.stringify({ organizationId, roleId }),
            signal: AbortSignal.timeout(config.INTERNAL_TIMEOUT_MS)
        });
        if (!response.ok) throw new Error(`RBAC recipient lookup failed with status ${response.status}`);
        const body = await response.json();
        if (!Array.isArray(body.userIds) || body.userIds.some((id) => typeof id !== "string")) {
            throw new Error("RBAC Service returned invalid recipient data");
        }
        return body.userIds;
    }

    return async function resolveRecipients(event) {
        const metadata = event.metadata;
        const direct = [];
        const teams = [];
        const roles = [];
        switch (event.eventType) {
            case "CaseAssigned":
                direct.push(...(metadata.recipientUserIds || []), ...(metadata.assignedUserIds || []));
                if (metadata.newAssignee) direct.push(metadata.newAssignee);
                teams.push(...(metadata.recipientTeamIds || []), ...(metadata.assignedTeamIds || []));
                break;
            case "CaseStatusChanged":
                if (metadata.newStatus !== "REJECTED") return [];
                direct.push(...(metadata.recipientUserIds || []));
                teams.push(...(metadata.recipientTeamIds || []));
                break;
            case "CaseResolved":
                direct.push(...(metadata.recipientUserIds || []));
                teams.push(...(metadata.recipientTeamIds || []));
                break;
            case "TaskCreated":
                direct.push(...(metadata.recipientUserIds || []));
                if (metadata.assignedToUserId) direct.push(metadata.assignedToUserId);
                if (metadata.assignedToTeamId) teams.push(metadata.assignedToTeamId);
                break;
            case "ApprovalRequested":
                if (metadata.approverId) direct.push(metadata.approverId);
                if (metadata.requiredRole) roles.push(metadata.requiredRole);
                break;
            case "ApprovalCompleted":
                if (metadata.requesterUserId) direct.push(metadata.requesterUserId);
                break;
            case "ApprovalChangesRequested":
                direct.push(...(metadata.recipientUserIds || []));
                break;
            default:
                return [];
        }

        const [teamMembers, roleMembers] = await Promise.all([
            Promise.all(unique(teams).map((teamId) => lookupTeamMembers(event.tenantId, teamId))),
            Promise.all(unique(roles).map((roleId) => lookupRoleMembers(event.tenantId, roleId)))
        ]);
        return unique([...direct, ...teamMembers.flat(), ...roleMembers.flat()])
            .filter((userId) => userId !== event.actorId);
    };
}

module.exports = { createRecipientResolver };
