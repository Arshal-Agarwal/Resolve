const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");

const envDefaults = {
    DATABASE_URL: "postgres://resolve:resolve@localhost:5432/resolve_test",
    JWT_JWKS_URL: "http://localhost:4001/.well-known/jwks.json",
    JWT_ISSUER: "resolve-authentication-service",
    REDIS_URL: "redis://localhost:6379",
    INTERNAL_SERVICE_TOKEN: "test-internal-service-token-at-least-32",
    INTERNAL_JWT_SECRET: "test-internal-jwt-secret-at-least-32-characters",
    RBAC_SERVICE_URL: "http://localhost:4300",
    USER_TEAM_SERVICE_URL: "http://localhost:8080",
    CASE_MANAGEMENT_SERVICE_URL: "http://localhost:3002"
};
for (const [name, value] of Object.entries(envDefaults)) {
    if (!process.env[name]) process.env[name] = value;
}

const { pool } = require("../src/db/pool");
const producer = require("../src/events/producer");
const { publishEvent } = require("../src/events/outboxRelay");
const originalQuery = pool.query;
const originalPublish = producer.publish;

afterEach(() => {
    pool.query = originalQuery;
    producer.publish = originalPublish;
});

function outboxEvent(retryCount = 0) {
    return {
        event_id: "11111111-1111-4111-8111-111111111111",
        topic: "resolve.task.created",
        aggregate_id: "22222222-2222-4222-8222-222222222222",
        payload: { eventId: "11111111-1111-4111-8111-111111111111" },
        retry_count: retryCount
    };
}

test("requeues a failed Kafka publish with backoff", async () => {
    const statements = [];
    pool.query = async (sql, values) => statements.push({ sql, values });
    producer.publish = async () => {
        throw new Error("broker unavailable");
    };

    await publishEvent(outboxEvent());

    assert.equal(statements.length, 1);
    assert.match(statements[0].sql, /SET status = 'pending'/);
    assert.deepEqual(statements[0].values.slice(0, 3), [
        "11111111-1111-4111-8111-111111111111", 1, 2000
    ]);
});

test("routes an exhausted event to its DLQ before marking it failed", async () => {
    const publishedTopics = [];
    const statements = [];
    pool.query = async (sql, values) => statements.push({ sql, values });
    producer.publish = async (topic, key, payload) => {
        publishedTopics.push(topic);
        if (topic === "resolve.task.created") throw new Error("broker unavailable");
        assert.equal(key, "22222222-2222-4222-8222-222222222222");
        assert.equal(payload.delivery.error, "broker unavailable");
    };

    await publishEvent(outboxEvent(4));

    assert.deepEqual(publishedTopics, [
        "resolve.task.created",
        "resolve.task.created.dlq"
    ]);
    assert.match(statements[0].sql, /SET status = 'failed'/);
    assert.equal(statements[0].values[1], 5);
});
