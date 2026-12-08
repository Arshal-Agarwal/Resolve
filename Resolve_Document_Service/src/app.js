const express = require("express");
const fakeAuth = require("./middleware/auth");
const documentsRouter = require("./routes/documents");
const pool = require("./db/pool");
const s3Client = require("./services/s3Client");

const app = express();
const swaggerUi = require("swagger-ui-express");
const YAML = require("yamljs");
const path = require("path");

const swaggerDocument = YAML.load(path.join(__dirname, "..", "openapi.yaml"));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.use(express.json());
app.use(fakeAuth);

const liveness = (req, res) => res.status(200).json({ status: "ok", service: "document-service" });
app.get("/health/live", liveness);
app.get("/health", liveness);
app.get("/health/ready", async (req, res) =>
{
    const checks = await Promise.allSettled([
        pool.query("SELECT 1"),
        s3Client.checkBucketHealth()
    ]);
    const databaseReady = checks[0].status === "fulfilled";
    const storageReady = checks[1].status === "fulfilled";
    const ready = databaseReady && storageReady;
    return res.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready",
        service: "document-service",
        checks: {
            database: databaseReady ? "up" : "down",
            objectStorage: storageReady ? "up" : "down"
        }
    });
});

app.use("/api/v1/cases/:caseId/documents", documentsRouter);

module.exports = app;