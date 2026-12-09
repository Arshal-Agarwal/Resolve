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

function requiredUrl(name) {
    const value = required(name);
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${name} must be a valid URL`);
    }
    if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error(`${name} must use HTTP or HTTPS`);
    }
    return url.toString().replace(/\/$/, "");
}

function requiredRedisUrl(name) {
    const value = required(name);
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${name} must be a valid Redis URL`);
    }
    if (!["redis:", "rediss:"].includes(url.protocol)) {
        throw new Error(`${name} must use Redis or Redis-over-TLS`);
    }
    return value;
}

const databaseUrl = required("DATABASE_URL");
if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error("DATABASE_URL must use the PostgreSQL protocol");
}

const internalServiceToken = required("INTERNAL_SERVICE_TOKEN");
if (internalServiceToken.length < 32) {
    throw new Error("INTERNAL_SERVICE_TOKEN must be at least 32 characters");
}

const kafkaBrokers = required("KAFKA_BOOTSTRAP_SERVERS")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
if (kafkaBrokers.length === 0) {
    throw new Error("KAFKA_BOOTSTRAP_SERVERS must contain at least one broker");
}

const scanTimeoutMs = positiveInteger("SCAN_TIMEOUT_MS", 120000);
const scanStaleAfterMs = positiveInteger("SCAN_STALE_AFTER_MS", 300000);
if (scanStaleAfterMs <= scanTimeoutMs) {
    throw new Error("SCAN_STALE_AFTER_MS must be greater than SCAN_TIMEOUT_MS");
}

const env = {
    nodeEnv: process.env.NODE_ENV || "development",
    port: positiveInteger("PORT", 3001),
    databaseUrl,
    jwtJwksUrl: requiredUrl("JWT_JWKS_URL"),
    jwtIssuer: required("JWT_ISSUER"),
    redisUrl: requiredRedisUrl("REDIS_URL"),
    internalServiceToken,
    rbacServiceUrl: requiredUrl("RBAC_SERVICE_URL"),
    userTeamServiceUrl: requiredUrl("USER_TEAM_SERVICE_URL"),
    caseManagementServiceUrl: requiredUrl("CASE_MANAGEMENT_SERVICE_URL"),
    workflowServiceUrl: requiredUrl("WORKFLOW_SERVICE_URL"),
    authServiceTimeoutMs: positiveInteger("AUTH_SERVICE_TIMEOUT_MS", 3000),
    rbacServiceTimeoutMs: positiveInteger("RBAC_SERVICE_TIMEOUT_MS", 3000),
    userTeamServiceTimeoutMs: positiveInteger("USER_TEAM_SERVICE_TIMEOUT_MS", 3000),
    caseServiceTimeoutMs: positiveInteger("CASE_SERVICE_TIMEOUT_MS", 3000),
    workflowServiceTimeoutMs: positiveInteger("WORKFLOW_SERVICE_TIMEOUT_MS", 3000),
    s3Endpoint: required("S3_ENDPOINT"),
    s3AccessKey: required("S3_ACCESS_KEY"),
    s3SecretKey: required("S3_SECRET_KEY"),
    s3Bucket: required("S3_BUCKET"),
    s3Region: required("S3_REGION"),
    maxUploadBytes: positiveInteger("MAX_UPLOAD_BYTES", 10485760),
    blockedMimeTypes: (process.env.BLOCKED_MIME_TYPES || "").split(",").map((value) => value.trim()).filter(Boolean),
    kafkaBrokers,
    kafkaTopic: required("KAFKA_TOPIC"),
    kafkaScannedTopic: process.env.KAFKA_SCANNED_TOPIC || "resolve.document.scanned",
    kafkaClientId: process.env.KAFKA_CLIENT_ID || "document-service",
    outboxPollIntervalMs: positiveInteger("OUTBOX_POLL_INTERVAL_MS", 5000),
    clamavHost: process.env.CLAMAV_HOST || "localhost",
    clamavPort: positiveInteger("CLAMAV_PORT", 3310),
    scanTimeoutMs,
    scanPollIntervalMs: positiveInteger("SCAN_POLL_INTERVAL_MS", 5000),
    scanMaxAttempts: positiveInteger("SCAN_MAX_ATTEMPTS", 5),
    scanRetryBaseMs: positiveInteger("SCAN_RETRY_BASE_MS", 5000),
    scanStaleAfterMs
};

module.exports = env;
