const test = require("node:test");
const assert = require("node:assert/strict");
const { ApiError } = require("../errors");
const { createSearchService, parsePage } = require("./search.service");

const config = {
    services: {
        cases: "http://cases",
        workflows: "http://workflows",
        userTeam: "http://users",
        rbac: "http://rbac"
    }
};

function itemFor(path) {
    if (path === "/api/v1/cases") return { id: "c1", title: "Budget Case", ref: "CASE-1", status: "open", summary: "", updatedAt: "2025-01-02T00:00:00Z" };
    if (path === "/api/v1/workflows") return { id: "w1", name: "Budget Workflow", description: "", status: "active", updatedAt: "2025-01-01T00:00:00Z" };
    if (path === "/api/v1/tasks/search") return { id: "t1", title: "Budget Task", description: "", status: "pending", caseId: "c1", updatedAt: "2025-01-03T00:00:00Z" };
    if (path === "/api/v1/users") return { id: "u1", name: "Budget User", email: "budget@example.test", updatedAt: "2025-01-04T00:00:00Z" };
    if (path === "/api/v1/teams") return { id: "team1", name: "Budget Team", description: "", updatedAt: "2025-01-05T00:00:00Z" };
    return { id: "role1", name: "Budget Role", description: "", updatedAt: "2025-01-06T00:00:00Z" };
}

test("search fans out with caller token and returns a unified ranked page", async () => {
    const requested = [];
    const service = createSearchService({
        config,
        httpClient: {
            async getJson(url, options) {
                requested.push({ url: new URL(url), options });
                return { content: [itemFor(new URL(url).pathname)], totalElements: 1 };
            }
        }
    });

    const result = await service.search({
        query: "Budget",
        page: 0,
        size: 10,
        accessToken: "caller-token"
    });

    assert.equal(requested.length, 6);
    assert.ok(requested.every(({ url, options }) =>
        url.searchParams.get("q") === "Budget" &&
        url.searchParams.get("size") === "10" &&
        options.accessToken === "caller-token"
    ));
    assert.equal(result.completeness, "complete");
    assert.equal(result.totalElements, 6);
    assert.deepEqual(result.content.map((item) => item.type), [
        "role", "team", "user", "task", "case", "workflow"
    ]);
    assert.equal(result.content[0].href, "/rbac/roles?roleId=role1");
    assert.equal("searchable" in result.content[0], false);
});

test("source outages reject the page and expose only sanitized source states", async () => {
    const service = createSearchService({
        config,
        httpClient: {
            async getJson(url) {
                const path = new URL(url).pathname;
                if (path === "/api/v1/rbac/roles/search") throw new ApiError(403, "UPSTREAM_FORBIDDEN", "forbidden");
                if (path === "/api/v1/teams") throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "offline");
                return { content: [], totalElements: 0 };
            }
        }
    });

    await assert.rejects(
        service.search({ query: "Budget", page: 0, size: 10, accessToken: "token" }),
        (error) => {
            assert.equal(error.status, 503);
            assert.deepEqual(error.details.sources.find((source) => source.type === "role"), {
                type: "role",
                status: "restricted"
            });
            assert.deepEqual(error.details.sources.find((source) => source.type === "team"), {
                type: "team",
                status: "unavailable"
            });
            return true;
        }
    );
});

test("all unavailable search sources produce an explicit service error", async () => {
    const service = createSearchService({
        config,
        httpClient: { async getJson() { throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "offline"); } }
    });
    await assert.rejects(
        service.search({ query: "Budget", page: 0, size: 10, accessToken: "token" }),
        (error) => error.status === 503 && error.code === "SEARCH_UNAVAILABLE"
    );
});

test("search result window is bounded and rejects invalid pagination", () => {
    assert.deepEqual(parsePage({ page: "4", size: "20" }), { page: 4, size: 20 });
    assert.throws(() => parsePage({ page: "5", size: "20" }), (error) => error.code === "SEARCH_RESULT_WINDOW_EXCEEDED");
    assert.throws(() => parsePage({ page: "-1", size: "10" }), (error) => error.code === "SEARCH_PAGINATION_INVALID");
});
