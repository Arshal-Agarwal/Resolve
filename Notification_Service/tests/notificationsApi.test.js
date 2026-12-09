const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createApp } = require("../src/app");

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const notificationId = "33333333-3333-4333-8333-333333333333";

async function withServer(run) {
    const calls = [];
    const app = createApp({ WEB_ORIGINS: ["http://localhost:5173"] }, {
        verifier: {
            async verify(token) {
                if (token !== "valid") throw Object.assign(new Error("invalid"), { status: 401, code: "AUTH_INVALID_TOKEN" });
                return { userId, tenantId };
            }
        },
        repository: {
            async list(query) {
                calls.push(["list", query]);
                return { content: [], page: query.page, size: query.size, totalElements: 0, totalPages: 0, unreadCount: 0 };
            },
            async markRead(query) {
                calls.push(["markRead", query]);
                return query.notificationId === notificationId
                    ? { id: notificationId, isRead: true }
                    : null;
            },
            async markAllRead(query) {
                calls.push(["markAllRead", query]);
                return 3;
            }
        },
        checkDatabase: async () => undefined,
        checkRedis: async () => undefined,
        isKafkaConnected: () => true
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    try {
        const address = server.address();
        await run(`http://127.0.0.1:${address.port}`, calls);
    } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

test("inbox endpoints require auth and scope repository calls to the authenticated user and tenant", async () => {
    await withServer(async (baseUrl, calls) => {
        const missing = await fetch(`${baseUrl}/api/v1/notifications`);
        assert.equal(missing.status, 401);

        const listed = await fetch(`${baseUrl}/api/v1/notifications?page=1&size=10`, {
            headers: { authorization: "Bearer valid" }
        });
        assert.equal(listed.status, 200);
        assert.deepEqual(calls[0], ["list", {
            tenantId,
            userId,
            page: 1,
            size: 10,
            unreadOnly: false
        }]);

        const marked = await fetch(`${baseUrl}/api/v1/notifications/${notificationId}/read`, {
            method: "PATCH",
            headers: { authorization: "Bearer valid" }
        });
        assert.equal(marked.status, 200);
        assert.deepEqual(calls[1][1], { tenantId, userId, notificationId });

        const allRead = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
            method: "PUT",
            headers: { authorization: "Bearer valid" }
        });
        assert.equal(allRead.status, 200);
        assert.deepEqual(await allRead.json(), { updatedCount: 3 });
        assert.deepEqual(calls[2], ["markAllRead", { userId, tenantId }]);
    });
});

test("cannot mark a notification outside the authenticated inbox", async () => {
    await withServer(async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/v1/notifications/44444444-4444-4444-8444-444444444444/read`, {
            method: "PATCH",
            headers: { authorization: "Bearer valid" }
        });
        assert.equal(response.status, 404);
        assert.equal((await response.json()).error.code, "NOTIFICATION_NOT_FOUND");
    });
});
