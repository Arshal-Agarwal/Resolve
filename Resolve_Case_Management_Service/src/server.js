require("dotenv").config();

const app = require("./app");
const env = require("./config/env");
const { pool } = require("./db/pool");
const { runMigrations } = require("./db/migrate");
const { closeRedisClient } = require("./cache/redisClient");
const { startOutboxRelay } = require("./events/outboxRelay");
const { startWorkflowAdvanceReconciler } = require("./cases/workflowAdvanceReconciler");
const { startWorkflowInstanceProvisioner } = require("./cases/workflowInstanceProvisioner");

async function start() {
    if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65535) {
        throw new Error("PORT must be an integer from 1 to 65535");
    }
    await runMigrations(pool);

    const stopOutboxRelay = startOutboxRelay();
    const stopWorkflowAdvanceReconciler = startWorkflowAdvanceReconciler();
    const stopWorkflowInstanceProvisioner = startWorkflowInstanceProvisioner();
    const server = app.listen(env.port, () => {
        console.log(`Case Management Service listening on port ${env.port}`);
    });

    async function shutdown(signal) {
        console.log(`${signal} received, shutting down Case Management Service`);
        server.close(async () => {
            const stopResult = await Promise.allSettled([
                stopOutboxRelay(),
                stopWorkflowAdvanceReconciler(),
                stopWorkflowInstanceProvisioner()
            ]);
            const results = await Promise.allSettled([closeRedisClient(), pool.end()]);
            results.push(...stopResult);
            for (const result of results) {
                if (result.status === "rejected") {
                    console.error("Case Management shutdown failed", result.reason);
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
    console.error("Failed to start Case Management Service", error);
    process.exitCode = 1;
});
