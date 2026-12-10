const test = require("node:test");
const assert = require("node:assert/strict");
const { ApiError } = require("../errors");
const { createDashboardService } = require("./dashboard.service");

const config = {
    services: {
        cases: "http://cases",
        workflows: "http://workflows",
        userTeam: "http://users",
        documents: "http://documents",
        notifications: "http://notifications",
        audit: "http://audit"
    }
};

function fakeResponse(url) {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/cases/summary")) {
        return { total: 3, byStatus: { open: 1, in_review: 1, blocked: 0, resolved: 1 }, byPriority: { low: 1, medium: 1, high: 1 }, recentCases: [{ id: "c1" }] };
    }
    if (parsed.pathname.endsWith("/approvals/summary")) return { pending: 2 };
    if (parsed.pathname.endsWith("/documents/summary")) {
        return {
            total: 7,
            byScanStatus: { pending: 1, scanning: 1, clean: 4, infected: 1, failed: 0 }
        };
    }
    if (parsed.pathname.endsWith("/notifications")) return { unreadCount: 4 };
    if (parsed.pathname.endsWith("/audit")) return { content: [{ id: "a1" }], totalElements: 9 };
    return { totalElements: parsed.searchParams.get("scanStatus") === "PENDING" ? 1 : 7 };
}

test("dashboard aggregates authorized owner-service responses and health", async () => {
    const requests = [];
    const service = createDashboardService({
        config,
        httpClient: {
            async getJson(url, options) {
                requests.push({ url: new URL(url), options });
                return fakeResponse(url);
            }
        },
        healthService: { async getServices() { return { complete: false, services: [{ name: "audit", status: "degraded" }] }; } }
    });

    const result = await service.getSummary("caller-token");
    assert.equal(requests.length, 8);
    assert.ok(requests.every(({ options }) => options.accessToken === "caller-token"));
    const auditRequest = requests.find(({ url }) => url.pathname.endsWith("/audit"));
    assert.equal(auditRequest.url.searchParams.get("sort"), "timestamp,desc");
    assert.equal(result.complete, false);
    assert.equal(result.cases.total, 3);
    assert.deepEqual(result.cases.byPriority, { low: 1, medium: 1, high: 1 });
    assert.equal(result.pendingApprovals, 2);
    assert.equal(result.documents.byScanStatus.pending, 1);
    assert.equal(result.unreadNotifications, 4);
    assert.deepEqual(result.services.services[0], { name: "audit", status: "degraded" });
});

test("dashboard marks a failed metric unavailable rather than returning a zero", async () => {
    const service = createDashboardService({
        config,
        httpClient: {
            async getJson(url) {
                if (new URL(url).pathname.endsWith("/cases/summary")) {
                    throw new ApiError(403, "UPSTREAM_FORBIDDEN", "forbidden");
                }
                return fakeResponse(url);
            }
        },
        healthService: { async getServices() { return { complete: true, services: [] }; } }
    });

    const result = await service.getSummary("caller-token");
    assert.equal(result.complete, false);
    assert.equal(result.cases, null);
    assert.equal(result.sources.find((source) => source.name === "cases").status, "restricted");
    assert.equal(
        result.sources.find((source) => source.name === "cases").failureReason,
        "permission_denied"
    );
});

test("dashboard reports sanitized upstream HTTP errors for unavailable metrics", async () => {
    const service = createDashboardService({
        config,
        httpClient: {
            async getJson(url) {
                if (new URL(url).pathname.endsWith("/documents/summary")) {
                    throw Object.assign(
                        new ApiError(502, "UPSTREAM_REQUEST_FAILED", "downstream error"),
                        { upstreamStatus: 404 }
                    );
                }
                return fakeResponse(url);
            }
        },
        healthService: { async getServices() { return { complete: true, services: [] }; } }
    });

    const result = await service.getSummary("caller-token");
    assert.deepEqual(result.sources.find((source) => source.name === "documents"), {
        name: "documents",
        status: "unavailable",
        failureReason: "upstream_error",
        upstreamStatus: 404
    });
});
