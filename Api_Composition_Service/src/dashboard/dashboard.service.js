function createDashboardService({ config, httpClient, healthService }) {
    function failureDetails(error) {
        const details = error && typeof error === "object" ? error : {};
        if (details.status === 403) {
            return { failureReason: "permission_denied" };
        }
        if (Number.isSafeInteger(details.upstreamStatus)) {
            return { failureReason: "upstream_error", upstreamStatus: details.upstreamStatus };
        }
        if (details.code === "UPSTREAM_UNAVAILABLE") {
            return { failureReason: "unavailable" };
        }
        return { failureReason: "invalid_response" };
    }

    async function readSource(name, fetchValue, accessToken) {
        try {
            return { name, status: "available", value: await fetchValue(accessToken) };
        } catch (error) {
            const status = error && typeof error === "object" ? error.status : undefined;
            return {
                name,
                status: status === 403 ? "restricted" : "unavailable",
                value: null,
                ...failureDetails(error)
            };
        }
    }

    async function pageTotal(url, accessToken) {
        const page = await httpClient.getJson(url, { accessToken });
        if (!Number.isSafeInteger(page.totalElements) || page.totalElements < 0) {
            throw new Error("Downstream page did not contain a valid total");
        }
        return page.totalElements;
    }

    function apiUrl(service, path, query = {}) {
        const url = new URL(`${config.services[service]}${path}`);
        for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
        return url;
    }

    return {
        async getSummary(accessToken) {
            const requests = [
                readSource("cases", async (token) => {
                    const value = await httpClient.getJson(apiUrl("cases", "/api/v1/cases/summary"), {
                        accessToken: token
                    });
                    if (!value || !Number.isSafeInteger(value.total) ||
                        !value.byStatus || !value.byPriority || !Array.isArray(value.recentCases)) {
                        throw new Error("Case summary response is invalid");
                    }
                    return value;
                }, accessToken),
                readSource("activeWorkflows", (token) => pageTotal(
                    apiUrl("workflows", "/api/v1/workflows", { status: "active", page: 0, size: 1 }),
                    token
                ), accessToken),
                readSource("activeUsers", (token) => pageTotal(
                    apiUrl("userTeam", "/api/v1/users", { status: "active", page: 0, size: 1 }),
                    token
                ), accessToken),
                readSource("teams", (token) => pageTotal(
                    apiUrl("userTeam", "/api/v1/teams", { page: 0, size: 1 }),
                    token
                ), accessToken),
                readSource("pendingApprovals", async (token) => {
                    const result = await httpClient.getJson(apiUrl("workflows", "/api/v1/approvals/summary"), {
                        accessToken: token
                    });
                    if (!Number.isSafeInteger(result.pending) || result.pending < 0) {
                        throw new Error("Approval summary response is invalid");
                    }
                    return result.pending;
                }, accessToken),
                readSource("documents", async (token) => {
                    const result = await httpClient.getJson(apiUrl("documents", "/api/v1/documents/summary"), {
                        accessToken: token
                    });
                    const statuses = ["pending", "scanning", "clean", "infected", "failed"];
                    if (!Number.isSafeInteger(result.total) || result.total < 0 ||
                        !result.byScanStatus ||
                        statuses.some((status) => !Number.isSafeInteger(result.byScanStatus[status]) ||
                            result.byScanStatus[status] < 0) ||
                        statuses.reduce((total, status) => total + result.byScanStatus[status], 0) !== result.total) {
                        throw new Error("Document summary response is invalid");
                    }
                    return result;
                }, accessToken),
                readSource("unreadNotifications", async (token) => {
                    const page = await httpClient.getJson(
                        apiUrl("notifications", "/api/v1/notifications", { page: 0, size: 1 }),
                        { accessToken: token }
                    );
                    if (!Number.isSafeInteger(page.unreadCount) || page.unreadCount < 0) {
                        throw new Error("Notification summary response is invalid");
                    }
                    return page.unreadCount;
                }, accessToken),
                readSource("recentActivity", async (token) => {
                    const page = await httpClient.getJson(
                        apiUrl("audit", "/api/v1/audit", {
                            page: 0,
                            size: 8,
                            sort: "timestamp,desc"
                        }),
                        { accessToken: token }
                    );
                    if (!Array.isArray(page.content) ||
                        !Number.isSafeInteger(page.totalElements) || page.totalElements < 0) {
                        throw new Error("Audit page response is invalid");
                    }
                    return { items: page.content, total: page.totalElements };
                }, accessToken)
            ];
            const outcomes = await Promise.all(requests);
            const values = Object.fromEntries(outcomes.map((item) => [item.name, item.value]));
            const sourceStatuses = outcomes.map(({ name, status, failureReason, upstreamStatus }) => ({
                name,
                status,
                ...(failureReason ? { failureReason } : {}),
                ...(upstreamStatus !== undefined ? { upstreamStatus } : {})
            }));
            const caseSummary = values.cases;
            const services = await healthService.getServices();

            return {
                generatedAt: new Date().toISOString(),
                complete: outcomes.every((item) => item.status === "available") && services.complete,
                sources: sourceStatuses,
                cases: caseSummary ? {
                    total: caseSummary.total,
                    byStatus: caseSummary.byStatus,
                    byPriority: caseSummary.byPriority,
                    recent: caseSummary.recentCases
                } : null,
                activeWorkflows: values.activeWorkflows,
                activeUsers: values.activeUsers,
                teams: values.teams,
                pendingApprovals: values.pendingApprovals,
                documents: values.documents || {
                    total: null,
                    byScanStatus: { pending: null, scanning: null, clean: null, infected: null, failed: null }
                },
                unreadNotifications: values.unreadNotifications,
                auditEventCount: values.recentActivity ? values.recentActivity.total : null,
                recentActivity: values.recentActivity ? values.recentActivity.items : null,
                services
            };
        }
    };
}

module.exports = { createDashboardService };
