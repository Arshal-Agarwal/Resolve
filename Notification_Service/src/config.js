require("dotenv").config();

const { z } = require("zod");

const brokers = z.string().default("localhost:9092").transform((value) =>
    value.split(",").map((item) => item.trim()).filter(Boolean)
);
const environmentSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3007),
    DATABASE_URL: z.string().url().refine(
        (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
        "DATABASE_URL must use PostgreSQL"
    ),
    REDIS_URL: z.string().url(),
    JWT_JWKS_URL: z.string().url(),
    JWT_ISSUER: z.string().min(1).default("resolve-authentication-service"),
    RBAC_SERVICE_URL: z.string().url(),
    USER_TEAM_SERVICE_URL: z.string().url(),
    INTERNAL_SERVICE_TOKEN: z.string().min(32),
    INTERNAL_JWT_SECRET: z.string().min(32),
    INTERNAL_JWT_ISSUER: z.string().min(1).default("resolve-internal-services"),
    KAFKA_BOOTSTRAP_SERVERS: brokers,
    KAFKA_CLIENT_ID: z.string().min(1).default("notification-service"),
    KAFKA_CONSUMER_GROUP_ID: z.string().min(1).default("resolve-notification-service"),
    KAFKA_MAX_DELIVERY_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    KAFKA_RETRY_BASE_MS: z.coerce.number().int().min(10).max(60_000).default(1000),
    INTERNAL_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(3000),
    WEB_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173")
}).superRefine((config, context) => {
    if (config.KAFKA_BOOTSTRAP_SERVERS.length === 0) {
        context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["KAFKA_BOOTSTRAP_SERVERS"],
            message: "At least one Kafka broker is required"
        });
    }
});

function loadConfig(environment = process.env) {
    const result = environmentSchema.safeParse(environment);
    if (!result.success) {
        throw new Error(`Invalid Notification Service configuration: ${result.error.message}`);
    }
    return {
        ...result.data,
        RBAC_SERVICE_URL: result.data.RBAC_SERVICE_URL.replace(/\/$/, ""),
        USER_TEAM_SERVICE_URL: result.data.USER_TEAM_SERVICE_URL.replace(/\/$/, ""),
        WEB_ORIGINS: result.data.WEB_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
    };
}

module.exports = { loadConfig };
