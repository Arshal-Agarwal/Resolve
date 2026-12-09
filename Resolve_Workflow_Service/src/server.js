const app = require("./app");
const env = require("./config/env");
const { pool } = require("./db/pool");
const { runMigrations } = require("./db/migrate");
const { closeRedisClient } = require("./cache/redisClient");
const { startOutboxRelay } = require("./events/outboxRelay");

async function start() {
    await runMigrations(pool);
    const stopOutboxRelay = startOutboxRelay();
    const server = app.listen(env.port, () => {
        console.log(`Workflow Service listening on port ${env.port}`);
    });

    async function shutdown(signal) {
        console.log(`${signal} received, shutting down Workflow Service`);
        server.close(async () => {
            const stopResult = await Promise.allSettled([stopOutboxRelay()]);
            const results = await Promise.allSettled([closeRedisClient(), pool.end()]);
            results.push(...stopResult);
            for (const result of results) {
                if (result.status === "rejected") {
                    console.error("Workflow shutdown failed", result.reason);
                    process.exitCode = 1;
                }
            }
        });
        setTimeout(() => process.exit(1), 10000).unref();
    }

    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
}

start().catch((error) => {
    console.error("Failed to start Workflow Service", error);
    process.exitCode = 1;
});
