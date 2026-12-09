const assert = require("node:assert/strict");
const { once } = require("node:events");
const { describe, it } = require("node:test");
const { createApp } = require("./app");

describe("API Composition Service routes", () => {
    it("serves the dashboard summary and its compatibility alias", async () => {
        const calls = [];
        const authenticate = (req, _res, next) => {
            req.userId = "user-id";
            req.organizationId = "organization-id";
            req.accessToken = "caller-token";
            next();
        };
        const app = createApp({
            config: { WEB_ORIGINS: [] },
            authenticate,
            authorization: {
                async requirePermission(input) {
                    calls.push(input);
                }
            },
            searchService: {},
            dashboardService: {
                async getSummary(accessToken) {
                    assert.equal(accessToken, "caller-token");
                    return { complete: true };
                }
            },
            healthService: {},
            checkRedis: async () => {}
        });
        const server = app.listen(0);
        await once(server, "listening");

        try {
            const address = server.address();
            const responses = await Promise.all([
                fetch(`http://127.0.0.1:${address.port}/api/v1/dashboard/summary`),
                fetch(`http://127.0.0.1:${address.port}/api/v1/dashboard`)
            ]);

            assert.deepEqual(responses.map((response) => response.status), [200, 200]);
            assert.deepEqual(await Promise.all(responses.map((response) => response.json())), [
                { complete: true },
                { complete: true }
            ]);
            assert.equal(calls.length, 2);
            assert.ok(calls.every((call) => call.permission === "DASHBOARD_READ"));
        } finally {
            server.close();
            await once(server, "close");
        }
    });
});
