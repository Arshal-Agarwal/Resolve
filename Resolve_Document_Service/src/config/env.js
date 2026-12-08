require("dotenv").config();

function required(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value.trim();
}

function positiveInteger(name, fallback) {
    const value = Number(process.env[name] || fallback);
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${name} must be a positive integer`);
    }
    return value;
}

const databaseUrl = required("DATABASE_URL");
if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error("DATABASE_URL must use the PostgreSQL protocol");
}

const kafkaBrokers = required("KAFKA_BOOTSTRAP_SERVERS")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
if (kafkaBrokers.length === 0) {
    throw new Error("KAFKA_BOOTSTRAP_SERVERS must contain at least one broker");
}

const env = {
    nodeEnv: process.env.NODE_ENV || "development",
    port: positiveInteger("PORT", 3000),
    databaseUrl,
    s3Endpoint: required("S3_ENDPOINT"),
    s3AccessKey: required("S3_ACCESS_KEY"),
    s3SecretKey: required("S3_SECRET_KEY"),
    s3Bucket: required("S3_BUCKET"),
    s3Region: required("S3_REGION"),
    enforceScanGate: process.env.ENFORCE_SCAN_GATE === "true",
    maxUploadBytes: positiveInteger("MAX_UPLOAD_BYTES", 10485760),
    blockedMimeTypes: (process.env.BLOCKED_MIME_TYPES || "").split(",").map((value) => value.trim()).filter(Boolean),
    kafkaBrokers,
    kafkaTopic: required("KAFKA_TOPIC"),
    kafkaClientId: process.env.KAFKA_CLIENT_ID || "document-service",
    outboxPollIntervalMs: positiveInteger("OUTBOX_POLL_INTERVAL_MS", 5000),
    clamavHost: process.env.CLAMAV_HOST || "localhost",
    clamavPort: positiveInteger("CLAMAV_PORT", 3310),
    scanPollIntervalMs: positiveInteger("SCAN_POLL_INTERVAL_MS", 5000)
};

module.exports = env;
