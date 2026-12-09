const express = require("express");
const documentsRouter = require("./routes/documents");
const pool = require("./db/pool");
const s3Client = require("./services/s3Client");
const { getRedisClient } = require("./cache/redisClient");
const { errorHandler } = require("./middleware/errorHandler");

const app = express();
const swaggerUi = require("swagger-ui-express");
const YAML = require("yamljs");
const path = require("path");

const swaggerDocument = YAML.load(path.join(__dirname, "..", "openapi.yaml"));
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

const liveness = (req, res) => res.status(200).json({ status: "ok", service: "document-service" });
app.get("/health/live", liveness);
app.get("/health", liveness);
app.get("/health/ready", async (req, res) =>
{
    const checks = await Promise.allSettled([
        pool.query("SELECT 1"),
        s3Client.checkBucketHealth(),
        getRedisClient().ping()
    ]);
    const databaseReady = checks[0].status === "fulfilled";
    const storageReady = checks[1].status === "fulfilled";
    const authorizationStoreReady = checks[2].status === "fulfilled";
    const ready = databaseReady && storageReady && authorizationStoreReady;
    return res.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready",
        service: "document-service",
        checks: {
            database: databaseReady ? "up" : "down",
            objectStorage: storageReady ? "up" : "down",
            authorizationStore: authorizationStoreReady ? "up" : "down"
        }
    });
});

app.use("/api/v1/cases/:caseId/documents", documentsRouter);
app.use("/api/v1/documents", documentsRouter);
app.use(errorHandler);

module.exports = app;