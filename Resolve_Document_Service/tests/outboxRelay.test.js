require("./testEnv");

const assert = require("node:assert/strict");
const { it } = require("node:test");
const env = require("../src/config/env");
const pool = require("../src/db/pool");
const producer = require("../src/kafka/producer");
const { getEventTopic, processEvent } = require("../src/workers/outboxRelay");

it("routes DocumentScanned events to their dedicated topic and marks them published", async () => {
    const originalQuery = pool.query;
    const originalPublish = producer.publish;
    const calls = [];
    pool.query = async (sql, values) => {
        calls.push({ kind: "database", sql, values });
        return { rowCount: 1, rows: [] };
    };
    producer.publish = async (topic, key, payload) => {
        calls.push({ kind: "publish", topic, key, payload });
    };

    try {
        const event = {
            id: "44444444-4444-4444-8444-444444444444",
            event_type: "DocumentScanned",
            aggregate_id: "55555555-5555-4555-8555-555555555555",
            retry_count: 0,
            payload: { eventType: "DocumentScanned" }
        };
        assert.equal(getEventTopic(event), env.kafkaScannedTopic);
        await processEvent(event);

        assert.equal(calls[0].kind, "publish");
        assert.equal(calls[0].topic, env.kafkaScannedTopic);
        assert.equal(calls[0].key, event.aggregate_id);
        assert.equal(calls[1].kind, "database");
        assert.match(calls[1].sql, /status = 'PUBLISHED'/);
        assert.deepEqual(calls[1].values, [event.id]);
    } finally {
        pool.query = originalQuery;
        producer.publish = originalPublish;
    }
});
