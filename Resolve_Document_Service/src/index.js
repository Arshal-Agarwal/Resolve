const app = require("./app");
const env = require("./config/env");
const { runOutboxRelay } = require("./workers/outboxRelay");
const { runScanRelay } = require("./workers/scanRelay");
const { closeRedisClient } = require("./cache/redisClient");
const pool = require("./db/pool");

const server = app.listen(env.port, () => {
    console.log(`document-service listening on port ${env.port}`);

    const outboxTimer = setInterval(() => {
        runOutboxRelay().catch((error) => {
            console.error("Outbox relay error:", error);
        });
    }, env.outboxPollIntervalMs);

    const scanTimer = setInterval(() => {
        runScanRelay().catch((error) => {
            console.error("Scan relay error:", error);
        });
    }, env.scanPollIntervalMs);

    async function shutdown(signal) {
        console.log(`${signal} received, shutting down Document Service`);
        clearInterval(outboxTimer);
        clearInterval(scanTimer);
        server.close(async () => {
            const results = await Promise.allSettled([
                closeRedisClient(),
                pool.end()
            ]);
            for (const result of results) {
                if (result.status === "rejected") {
                    console.error("Document Service shutdown failed:", result.reason.message);
                    process.exitCode = 1;
                }
            }
        });
        setTimeout(() => process.exit(1), 10000).unref();
    }

    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
});