const { Kafka } = require("kafkajs");
const { InvalidNotificationEventError } = require("./eventProcessor");

const subscriptions = [
    "resolve.case.assigned",
    "resolve.case.statuschanged",
    "resolve.case.resolved",
    "resolve.task.created",
    "resolve.approval.requested",
    "resolve.approval.completed",
    "resolve.approval.changes_requested"
];

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function createKafkaConsumer(config, repository, processor, logger = console, kafkaFactory = (options) => new Kafka(options)) {
    const kafka = kafkaFactory({
        clientId: config.KAFKA_CLIENT_ID,
        brokers: config.KAFKA_BOOTSTRAP_SERVERS
    });
    const consumer = kafka.consumer({ groupId: config.KAFKA_CONSUMER_GROUP_ID });
    const producer = kafka.producer();
    let connected = false;
    let starting = false;
    let stopped = false;

    async function publishDeadLetter(topic, partition, offset, message, error) {
        await producer.connect();
        let event;
        try {
            event = message.value === null ? null : JSON.parse(message.value.toString("utf8"));
        } catch {
            event = null;
        }
        const payload = event && typeof event === "object"
            ? {
                ...event,
                delivery: {
                    originalTopic: topic,
                    originalPartition: partition,
                    originalOffset: offset,
                    failedAt: new Date().toISOString(),
                    error: String(error).slice(0, 2000)
                }
            }
            : {
                invalidMessage: message.value?.toString("base64") ?? null,
                delivery: {
                    originalTopic: topic,
                    originalPartition: partition,
                    originalOffset: offset,
                    failedAt: new Date().toISOString(),
                    error: String(error).slice(0, 2000)
                }
            };
        await producer.send({
            topic: `${topic}.dlq`,
            messages: [{
                key: event && typeof event.resourceId === "string" ? event.resourceId : null,
                value: JSON.stringify(payload)
            }]
        });
    }

    async function commit(topic, partition, offset) {
        await consumer.commitOffsets([{
            topic,
            partition,
            offset: (BigInt(offset) + 1n).toString()
        }]);
    }

    async function handleMessage({ topic, partition, message }) {
        const offset = message.offset;
        const rawMessage = message.value;
        let eventId = null;
        try {
            if (rawMessage !== null) {
                const parsed = JSON.parse(rawMessage.toString("utf8"));
                if (parsed && typeof parsed.eventId === "string") eventId = parsed.eventId;
            }
        } catch {
            // The invalid payload is retained in the processing table and DLQ.
        }
        const delivery = await repository.recordAttempt({
            topic, partition, offset, eventId, rawMessage
        });
        if (delivery.status !== "PENDING") {
            await commit(topic, partition, offset);
            return;
        }

        let attempt = delivery.attempt_count;
        for (;;) {
            try {
                await processor.process(topic, rawMessage, { topic, partition, offset });
                await commit(topic, partition, offset);
                return;
            } catch (error) {
                if (error instanceof InvalidNotificationEventError) {
                    await publishDeadLetter(topic, partition, offset, message, error.message);
                    await repository.markDeadLettered({ topic, partition, offset, eventId, error: error.message });
                    await commit(topic, partition, offset);
                    return;
                }
                if (attempt >= config.KAFKA_MAX_DELIVERY_ATTEMPTS) {
                    await publishDeadLetter(topic, partition, offset, message, error);
                    await repository.markDeadLettered({ topic, partition, offset, eventId, error });
                    await commit(topic, partition, offset);
                    logger.error("Notification event moved to DLQ after retries", error);
                    return;
                }
                await sleep(Math.min(config.KAFKA_RETRY_BASE_MS * (2 ** (attempt - 1)), 300000));
                const next = await repository.recordAttempt({
                    topic, partition, offset, eventId, rawMessage
                });
                attempt = next.attempt_count;
            }
        }
    }

    async function start() {
        if (starting || connected || stopped) return;
        starting = true;
        try {
            await consumer.connect();
            await consumer.subscribe({ topics: subscriptions, fromBeginning: false });
            connected = true;
            void consumer.run({
                autoCommit: false,
                eachMessage: handleMessage
            }).catch((error) => {
                connected = false;
                logger.error("Notification Kafka consumer stopped unexpectedly", error);
                if (!stopped) {
                    setTimeout(() => {
                        void start().catch((restartError) =>
                            logger.error("Notification Kafka consumer restart failed", restartError)
                        );
                    }, 5000).unref();
                }
            });
        } finally {
            starting = false;
        }
    }

    async function stop() {
        stopped = true;
        connected = false;
        await Promise.allSettled([consumer.disconnect(), producer.disconnect()]);
    }

    return { start, stop, isConnected: () => connected, subscriptions };
}

module.exports = { createKafkaConsumer, subscriptions };
