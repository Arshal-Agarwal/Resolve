const express = require("express");
const { createNotificationRouter } = require("./notifications/routes");
const { errorHandler } = require("./errors");

function createApp(config, dependencies) {
    const app = express();
    const allowedOrigins = new Set(config.WEB_ORIGINS);
    app.disable("x-powered-by");
    app.use((req, res, next) => {
        const origin = req.get("origin");
        if (origin && allowedOrigins.has(origin)) {
            res.setHeader("Access-Control-Allow-Origin", origin);
            res.setHeader("Vary", "Origin");
            res.setHeader("Access-Control-Allow-Credentials", "true");
            res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-Idempotency-Key, X-Request-Id, X-Resolve-Client");
            res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, OPTIONS");
        }
        if (req.method === "OPTIONS") return res.sendStatus(origin && allowedOrigins.has(origin) ? 204 : 403);
        return next();
    });
    app.use(express.json({ limit: "100kb" }));
    app.get("/health/live", (_req, res) => res.status(200).json({ status: "ok", service: "notification-service" }));
    app.get("/health/ready", async (_req, res) => {
        const checks = { database: "up", redis: "up", kafka: dependencies.isKafkaConnected() ? "up" : "down" };
        try {
            await dependencies.checkDatabase();
        } catch {
            checks.database = "down";
        }
        try {
            await dependencies.checkRedis();
        } catch {
            checks.redis = "down";
        }
        const ready = Object.values(checks).every((status) => status === "up");
        res.status(ready ? 200 : 503).json({
            status: ready ? "ready" : "not_ready",
            service: "notification-service",
            checks
        });
    });
    app.use("/api/v1/notifications", createNotificationRouter(dependencies));
    app.use((_req, res) => res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } }));
    app.use(errorHandler);
    return app;
}

module.exports = { createApp };
