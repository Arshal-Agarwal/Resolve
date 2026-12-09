const { loadConfig } = require("./config");
const { createPool } = require("./db/pool");
const { runMigrations } = require("./db/migrate");
const { createJwtVerifier } = require("./auth/jwt");
const { createNotificationRepository } = require("./notifications/repository");
const { createRecipientResolver } = require("./security/recipientResolver");
const { createNotificationEventProcessor } = require("./events/eventProcessor");
const { createKafkaConsumer } = require("./events/kafkaConsumer");
const { createApp } = require("./app");
const Redis = require("ioredis");

async function start() {
    const config = loadConfig();
    const pool = createPool(config.DATABASE_URL);
    const redis = new Redis(config.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false
    });
    const repository = createNotificationRepository(pool);
    const verifier = await createJwtVerifier({
        jwksUrl: config.JWT_JWKS_URL,
        issuer: config.JWT_ISSUER,
        redis
    });
    const processor = createNotificationEventProcessor({
        repository,
        resolveRecipients: createRecipientResolver(config)
    });
    const kafka = createKafkaConsumer(config, repository, processor);

    await runMigrations(pool);
    await redis.connect();
    const app = createApp(config, {
        repository,
        verifier,
        checkDatabase: () => pool.query("SELECT 1"),
        checkRedis: () => redis.ping(),
        isKafkaConnected: kafka.isConnected
    });
    const server = app.listen(config.PORT, () => {
        console.log(`Notification Service listening on port ${config.PORT}`);
    });

    const startConsumer = async () => {
        try {
            await kafka.start();
        } catch (error) {
            console.error("Notification Kafka consumer could not start; retrying", error);
            if (!shuttingDown) setTimeout(startConsumer, 5000).unref();
        }
    };
    let shuttingDown = false;
    void startConsumer();

    async function shutdown(signal) {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`${signal} received, shutting down Notification Service`);
        server.close(async () => {
            const results = await Promise.allSettled([kafka.stop(), redis.quit(), pool.end()]);
            for (const result of results) {
                if (result.status === "rejected") {
                    console.error("Notification Service shutdown failed", result.reason);
                    process.exitCode = 1;
                }
            }
        });
    }

    process.once("SIGTERM", () => void shutdown("SIGTERM"));
    process.once("SIGINT", () => void shutdown("SIGINT"));
}

start().catch((error) => {
    console.error("Failed to start Notification Service", error);
    process.exitCode = 1;
});
