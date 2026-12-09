const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const swaggerUi = require("swagger-ui-express");
const YAML = require("yaml");
const { pool } = require("./db/pool");
const { getRedisClient } = require("./cache/redisClient");
const { requestContext } = require("./middleware/requestContext");
const { errorHandler } = require("./middleware/errorHandler");
const { HttpError } = require("./errors/HttpError");
const { router: workflowsRouter } = require("./workflows/workflows.routes");
const { router: runtimeRouter } = require("./runtime/runtime.routes");
const { router: progressionRouter } = require("./runtime/progression.routes");
const { router: documentResourcesRouter } = require("./runtime/documentResources.routes");

const app = express();
const swaggerDocument = YAML.parse(fs.readFileSync(path.join(__dirname, "..", "openapi.yaml"), "utf8"));
const allowedOrigins = new Set((process.env.WEB_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean));

app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && allowedOrigins.has(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-Idempotency-Key, X-Request-Id, X-Resolve-Client");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(origin && allowedOrigins.has(origin) ? 204 : 403);
    return next();
});

app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.use(express.json({ limit: "1mb" }));
app.use(requestContext);

const liveness = (req, res) => res.status(200).json({ status: "ok", service: "workflow-service" });
app.get("/health", liveness);
app.get("/health/live", liveness);
app.get("/health/ready", async (req, res) => {
    const checks = await Promise.allSettled([pool.query("SELECT 1"), getRedisClient().ping()]);
    const database = checks[0].status === "fulfilled" ? "up" : "down";
    const authorizationStore = checks[1].status === "fulfilled" ? "up" : "down";
    const ready = database === "up" && authorizationStore === "up";
    return res.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready",
        service: "workflow-service",
        checks: { database, authorizationStore }
    });
});

app.use("/api/v1/workflows", workflowsRouter);
app.use("/api/v1", runtimeRouter);
app.use("/internal/v1", progressionRouter);
app.use("/internal/v1", documentResourcesRouter);
app.use((req, res, next) => next(new HttpError(404, "ROUTE_NOT_FOUND", "Route not found")));
app.use(errorHandler);

module.exports = app;
