const test = require("node:test");
const assert = require("node:assert/strict");
const { ApiError } = require("../errors");
const { createHealthService } = require("./health.service");

test("service health aggregation exposes only sanitized service names and states", async () => {
    const config = {
        HEALTH_TIMEOUT_MS: 100,
        services: {
            authentication: "http://auth.internal",
            workflow: "http://workflow.internal",
            audit: "http://audit.internal"
        }
    };
    const service = createHealthService({
        config,
        httpClient: {
            async getJson(url) {
                if (url.startsWith("http://auth.internal")) {
                    return { status: "ready", service: "auth", internalHost: "secret.local" };
                }
                if (url.startsWith("http://workflow.internal")) {
                    throw Object.assign(new ApiError(503, "UPSTREAM_REQUEST_FAILED", "failed"), {
                        upstreamStatus: 503
                    });
                }
                throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "offline");
            }
        }
    });

    const result = await service.getServices();
    assert.equal(result.complete, false);
    assert.deepEqual(result.services, [
        { name: "authentication", status: "operational" },
        {
            name: "workflow",
            status: "degraded",
            failureReason: "upstream_error",
            upstreamStatus: 503
        },
        { name: "audit", status: "unavailable", failureReason: "unavailable" }
    ]);
    assert.equal(JSON.stringify(result).includes("secret.local"), false);
});
