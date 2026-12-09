require("dotenv").config();

function required(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value.trim();
}

function requiredHttpUrl(name) {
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

const databaseUrl = required("DATABASE_URL");
if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error("DATABASE_URL must use the PostgreSQL protocol");
}

const internalServiceToken = required("INTERNAL_SERVICE_TOKEN");
if (internalServiceToken.length < 32) {
    throw new Error("INTERNAL_SERVICE_TOKEN must be at least 32 characters");
}
const internalJwtSecret = required("INTERNAL_JWT_SECRET");
if (internalJwtSecret.length < 32) {
    throw new Error("INTERNAL_JWT_SECRET must be at least 32 characters");
}

function optionalHttpUrl(name) {
    const value = process.env[name];
    if (!value || !value.trim()) {
        return null;
    }
    let url;
    try {
        url = new URL(value.trim());
    } catch {
        throw new Error(`${name} must be a valid URL`);
    }
    if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error(`${name} must use HTTP or HTTPS`);
    }
    return url.toString().replace(/\/$/, "");
}

module.exports = {
    nodeEnv: process.env.NODE_ENV || "development",
    port: positiveInteger("PORT", 3003),
    databaseUrl,
    jwtJwksUrl: requiredHttpUrl("JWT_JWKS_URL"),
    jwtIssuer: required("JWT_ISSUER"),
    redisUrl: requiredRedisUrl("REDIS_URL"),
    internalServiceToken,
    internalJwtSecret,
    internalJwtIssuer: process.env.INTERNAL_JWT_ISSUER || "resolve-internal-services",
    rbacServiceUrl: requiredHttpUrl("RBAC_SERVICE_URL"),
    userTeamServiceUrl: requiredHttpUrl("USER_TEAM_SERVICE_URL"),
    workflowServiceUrl: optionalHttpUrl("WORKFLOW_SERVICE_URL"),
    authServiceTimeoutMs: positiveInteger("AUTH_SERVICE_TIMEOUT_MS", 3000),
    rbacServiceTimeoutMs: positiveInteger("RBAC_SERVICE_TIMEOUT_MS", 3000),
    userTeamServiceTimeoutMs: positiveInteger("USER_TEAM_SERVICE_TIMEOUT_MS", 3000),
    workflowServiceTimeoutMs: positiveInteger("WORKFLOW_SERVICE_TIMEOUT_MS", 3000),
    kafkaBootstrapServers: kafkaBrokers(),
    kafkaClientId: process.env.KAFKA_CLIENT_ID || "case-management-service",
    outboxPollIntervalMs: positiveInteger("OUTBOX_POLL_INTERVAL_MS", 5000)
};
