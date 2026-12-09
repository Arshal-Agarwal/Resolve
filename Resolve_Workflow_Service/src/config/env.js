require("dotenv").config();

function required(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value.trim();
}

function httpUrl(name) {
    let url;
    try {
        url = new URL(required(name));
    } catch {
        throw new Error(`${name} must be a valid URL`);
    }
    if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error(`${name} must use HTTP or HTTPS`);
    }
    return url.toString().replace(/\/$/, "");
}

function positiveInteger(name, fallback) {
    const value = Number(process.env[name] || fallback);
    if (!Number.isSafeInteger(value) || value <= 0) {
        throw new Error(`${name} must be a positive integer`);
    }
    return value;
}

function kafkaBrokers() {
    return (process.env.KAFKA_BOOTSTRAP_SERVERS || "localhost:9092")
        .split(",")
        .map((broker) => broker.trim())
        .filter(Boolean);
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
const internalJwtSecret = required("INTERNAL_JWT_SECRET");
if (internalServiceToken.length < 32 || internalJwtSecret.length < 32) {
    throw new Error("Internal service credentials must be at least 32 characters");
}
const port = positiveInteger("PORT", 3004);
if (port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
}

module.exports = {
    port,
    databaseUrl,
    jwtJwksUrl: httpUrl("JWT_JWKS_URL"),
    jwtIssuer: required("JWT_ISSUER"),
    redisUrl: requiredRedisUrl("REDIS_URL"),
    rbacServiceUrl: httpUrl("RBAC_SERVICE_URL"),
    userTeamServiceUrl: httpUrl("USER_TEAM_SERVICE_URL"),
    caseManagementServiceUrl: httpUrl("CASE_MANAGEMENT_SERVICE_URL"),
    internalServiceToken,
    internalJwtSecret,
    internalJwtIssuer: process.env.INTERNAL_JWT_ISSUER || "resolve-internal-services",
    authServiceTimeoutMs: positiveInteger("AUTH_SERVICE_TIMEOUT_MS", 3000),
    rbacServiceTimeoutMs: positiveInteger("RBAC_SERVICE_TIMEOUT_MS", 3000),
    userTeamServiceTimeoutMs: positiveInteger("USER_TEAM_SERVICE_TIMEOUT_MS", 3000),
    caseServiceTimeoutMs: positiveInteger("CASE_SERVICE_TIMEOUT_MS", 3000),
    kafkaBootstrapServers: kafkaBrokers(),
    kafkaClientId: process.env.KAFKA_CLIENT_ID || "workflow-service",
    outboxPollIntervalMs: positiveInteger("OUTBOX_POLL_INTERVAL_MS", 5000)
};
