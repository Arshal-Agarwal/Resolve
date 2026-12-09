const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createKafkaConsumer } = require("../src/events/kafkaConsumer");

function createKafkaFixture() {
    const calls = { commits: [], deadLetters: [], eachMessage: null };
    const kafka = {
        consumer() {
            return {
                async connect() {},
                async subscribe() {},
                async run({ eachMessage }) {
                    calls.eachMessage = eachMessage;
                },
                async commitOffsets(offsets) {
                    calls.commits.push(offsets);
                },
                async disconnect() {}
            };
        },
        producer() {
            return {
                async connect() {},
                async send(message) {
                    calls.deadLetters.push(message);
                },
                async disconnect() {}
            };
        }
    };
    return { calls, kafka };
}

const config = {
    KAFKA_CLIENT_ID: "notification-service-test",
    KAFKA_BOOTSTRAP_SERVERS: ["localhost:9092"],
    KAFKA_CONSUMER_GROUP_ID: "notification-test",
    KAFKA_MAX_DELIVERY_ATTEMPTS: 2,
    KAFKA_RETRY_BASE_MS: 1
};
const topic = "resolve.case.assigned";
const message = {
    offset: "5",
    value: Buffer.from(JSON.stringify({
        eventId: "11111111-1111-4111-8111-111111111111",
        resourceId: "22222222-2222-4222-8222-222222222222"
    }))
};

test("retries persistence failures and commits only after processing succeeds", async () => {
    const { calls, kafka } = createKafkaFixture();
    let attempts = 0;
    let processingCalls = 0;
    const repository = {
        async recordAttempt() {
            attempts += 1;
            return { status: "PENDING", attempt_count: attempts };
        }
    };
    const processor = {
        async process() {
            processingCalls += 1;
            if (processingCalls === 1) throw new Error("database unavailable");
        }
    };
    const consumer = createKafkaConsumer(config, repository, processor, { error() {} }, () => kafka);

    await consumer.start();
    await calls.eachMessage({ topic, partition: 0, message, heartbeat: async () => {} });

    assert.equal(processingCalls, 2);
    assert.equal(attempts, 2);
    assert.deepEqual(calls.commits, [[{ topic, partition: 0, offset: "6" }]]);
    await consumer.stop();
});

test("skips duplicate processed offsets and commits them without repeating effects", async () => {
    const { calls, kafka } = createKafkaFixture();
    let processingCalls = 0;
    const consumer = createKafkaConsumer(
        config,
        { async recordAttempt() { return { status: "PROCESSED", attempt_count: 1 }; } },
        { async process() { processingCalls += 1; } },
        { error() {} },
        () => kafka
    );

    await consumer.start();
    await calls.eachMessage({ topic, partition: 1, message, heartbeat: async () => {} });

    assert.equal(processingCalls, 0);
    assert.deepEqual(calls.commits, [[{ topic, partition: 1, offset: "6" }]]);
    await consumer.stop();
});

test("dead-letters exhausted processing failures before committing the offset", async () => {
    const { calls, kafka } = createKafkaFixture();
    let attempts = 0;
    let markedDeadLettered = false;
    const repository = {
        async recordAttempt() {
            attempts += 1;
            return { status: "PENDING", attempt_count: attempts };
        },
        async markDeadLettered() {
            markedDeadLettered = true;
        }
    };
    const consumer = createKafkaConsumer(
        config,
        repository,
        { async process() { throw new Error("database unavailable"); } },
        { error() {} },
        () => kafka
    );

    await consumer.start();
    await calls.eachMessage({ topic, partition: 0, message, heartbeat: async () => {} });

    assert.equal(markedDeadLettered, true);
    assert.equal(calls.deadLetters.length, 1);
    assert.equal(calls.deadLetters[0].topic, `${topic}.dlq`);
    assert.equal(JSON.parse(calls.deadLetters[0].messages[0].value).delivery.originalOffset, "5");
    assert.deepEqual(calls.commits, [[{ topic, partition: 0, offset: "6" }]]);
    await consumer.stop();
});
