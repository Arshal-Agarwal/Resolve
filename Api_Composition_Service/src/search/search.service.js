const { ApiError } = require("../errors");

const MAX_WINDOW = 100;
const SEARCH_SOURCES = Object.freeze({
    case: {
        service: "cases",
        path: "/api/v1/cases",
        map(item) {
            return {
                type: "case",
                id: item.id,
                title: item.title,
                subtitle: [item.ref, item.status].filter(Boolean).join(" - "),
                href: `/cases/${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.ref, item.summary]
            };
        }
    },
    workflow: {
        service: "workflows",
        path: "/api/v1/workflows",
        map(item) {
            return {
                type: "workflow",
                id: item.id,
                title: item.name,
                subtitle: item.status || "Workflow",
                href: `/workflows/${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.description]
            };
        }
    },
    task: {
        service: "workflows",
        path: "/api/v1/tasks/search",
        map(item) {
            return {
                type: "task",
                id: item.id,
                title: item.title,
                subtitle: [item.status, item.caseId].filter(Boolean).join(" - "),
                href: `/tasks?taskId=${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.description]
            };
        }
    },
    user: {
        service: "userTeam",
        path: "/api/v1/users",
        map(item) {
            return {
                type: "user",
                id: item.id,
                title: item.name || item.fullName || item.username,
                subtitle: item.email || item.username || "User",
                href: `/users?userId=${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.email, item.username]
            };
        }
    },
    team: {
        service: "userTeam",
        path: "/api/v1/teams",
        map(item) {
            return {
                type: "team",
                id: item.id,
                title: item.name,
                subtitle: item.description || "Team",
                href: `/teams?teamId=${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.description]
            };
        }
    },
    role: {
        service: "rbac",
        path: "/api/v1/rbac/roles/search",
        map(item) {
            return {
                type: "role",
                id: item.id,
                title: item.name,
                subtitle: item.description || "Role",
                href: `/rbac/roles?roleId=${encodeURIComponent(item.id)}`,
                updatedAt: item.updatedAt || null,
                searchable: [item.description]
            };
        }
    }
});

function getRelevance(query, item) {
    const needle = query.toLocaleLowerCase();
    const values = [item.title, ...item.searchable]
        .filter((value) => typeof value === "string")
        .map((value) => value.toLocaleLowerCase());
    if (values.some((value) => value === needle)) return 0;
    if (values.some((value) => value.startsWith(needle))) return 1;
    return 2;
}

function parsePage(query) {
    const parsedPage = query.page === undefined ? 0 : Number(query.page);
    const parsedSize = query.size === undefined ? 10 : Number(query.size);
    if (!Number.isSafeInteger(parsedPage) || parsedPage < 0 ||
        !Number.isSafeInteger(parsedSize) || parsedSize < 1 || parsedSize > 100) {
        throw new ApiError(400, "SEARCH_PAGINATION_INVALID", "page must be non-negative and size must be between 1 and 100");
    }
    if ((parsedPage + 1) * parsedSize > MAX_WINDOW) {
        throw new ApiError(400, "SEARCH_RESULT_WINDOW_EXCEEDED", "Search supports browsing up to 100 results; refine the query to continue");
    }
    return { page: parsedPage, size: parsedSize };
}

function mapAndValidate(source, body, requestSize) {
    if (!body || !Array.isArray(body.content) ||
        body.content.length > requestSize ||
        !Number.isSafeInteger(body.totalElements) || body.totalElements < body.content.length) {
        throw new ApiError(502, "UPSTREAM_INVALID_RESPONSE", "A downstream service returned an invalid search response");
    }
    return body.content.map((item) => {
        const mapped = source.map(item);
        if (!item || typeof mapped.id !== "string" || !mapped.id ||
            typeof mapped.title !== "string" || !mapped.title ||
            typeof mapped.subtitle !== "string" ||
            (mapped.updatedAt !== null &&
                (typeof mapped.updatedAt !== "string" || !Number.isFinite(Date.parse(mapped.updatedAt))))) {
            throw new ApiError(502, "UPSTREAM_INVALID_RESPONSE", "A downstream service returned an invalid search item");
        }
        return mapped;
    });
}

function createSearchService({ config, httpClient }) {
    return {
        async search({ query, page, size, type, accessToken }) {
            const selectedTypes = type ? [type] : Object.keys(SEARCH_SOURCES);
            const requestSize = Math.min(MAX_WINDOW, (page + 1) * size);
            const outcomes = await Promise.all(selectedTypes.map(async (resultType) => {
                const source = SEARCH_SOURCES[resultType];
                const url = new URL(`${config.services[source.service]}${source.path}`);
                url.searchParams.set("q", query);
                url.searchParams.set("page", "0");
                url.searchParams.set("size", String(requestSize));
                try {
                    const body = await httpClient.getJson(url, { accessToken });
                    return {
                        type: resultType,
                        status: "available",
                        totalElements: body.totalElements,
                        items: mapAndValidate(source, body, requestSize)
                    };
                } catch (error) {
                    return {
                        type: resultType,
                        status: error.status === 403 ? "restricted" : "unavailable",
                        totalElements: null,
                        items: []
                    };
                }
            }));

            const failedSources = outcomes.filter((outcome) => outcome.status === "unavailable");
            if (failedSources.length) {
                throw new ApiError(
                    503,
                    "SEARCH_UNAVAILABLE",
                    "Search is temporarily unavailable because one or more sources did not respond",
                    { sources: outcomes.map(({ type: sourceType, status }) => ({ type: sourceType, status })) }
                );
            }

            const available = outcomes.filter((outcome) => outcome.status === "available");
            const items = available.flatMap((outcome) => outcome.items.map((item) => ({
                ...item,
                rank: getRelevance(query, item)
            })));
            items.sort((left, right) => {
                const leftUpdated = Date.parse(left.updatedAt || "");
                const rightUpdated = Date.parse(right.updatedAt || "");
                const timeOrder = (Number.isFinite(rightUpdated) ? rightUpdated : 0) -
                    (Number.isFinite(leftUpdated) ? leftUpdated : 0);
                if (left.rank !== right.rank) return left.rank - right.rank;
                if (timeOrder !== 0) return timeOrder;
                if (left.type !== right.type) return left.type < right.type ? -1 : 1;
                return left.id === right.id ? 0 : left.id < right.id ? -1 : 1;
            });

            const totalElements = available.reduce((total, outcome) => total + outcome.totalElements, 0);
            const start = page * size;
            const resultItems = items.slice(start, start + size).map(({ searchable, ...item }) => item);
            const resultWindowLimited = totalElements !== null && totalElements > MAX_WINDOW;

            return {
                content: resultItems,
                page,
                size,
                totalElements,
                totalPages: Math.ceil(totalElements / size),
                hasMore: totalElements > start + resultItems.length,
                resultWindowLimited,
                completeness: "complete",
                sources: outcomes.map(({ type: sourceType, status }) => ({ type: sourceType, status }))
            };
        }
    };
}

module.exports = { createSearchService, parsePage, SEARCH_SOURCES };
