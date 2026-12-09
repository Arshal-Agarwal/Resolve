require("dotenv").config();

const { z } = require("zod");

const url = z.string().url();
const schema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3008),
    JWT_JWKS_URL: url,
    JWT_ISSUER: z.string().min(1),
    REDIS_URL: url,
    INTERNAL_SERVICE_TOKEN: z.string().min(32),
    WEB_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173"),
    AUTH_SERVICE_URL: url,
    ORGANIZATION_SERVICE_URL: url,
    RBAC_SERVICE_URL: url,
    USER_TEAM_SERVICE_URL: url,
    CASE_MANAGEMENT_SERVICE_URL: url,
    WORKFLOW_SERVICE_URL: url,
    DOCUMENT_SERVICE_URL: url,
    AUDIT_SERVICE_URL: url,
    NOTIFICATION_SERVICE_URL: url,
    UPSTREAM_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(3000),
    HEALTH_TIMEOUT_MS: z.coerce.number().int().min(100).max(10000).default(1500)
});

function loadConfig(environment = process.env) {
    const parsed = schema.safeParse(environment);
    if (!parsed.success) {
        throw new Error(`Invalid API Composition Service configuration: ${parsed.error.message}`);
    }

    const values = parsed.data;
    const serviceUrls = {
        authentication: values.AUTH_SERVICE_URL,
        organization: values.ORGANIZATION_SERVICE_URL,
        rbac: values.RBAC_SERVICE_URL,
        userTeam: values.USER_TEAM_SERVICE_URL,
        cases: values.CASE_MANAGEMENT_SERVICE_URL,
        workflows: values.WORKFLOW_SERVICE_URL,
        documents: values.DOCUMENT_SERVICE_URL,
        audit: values.AUDIT_SERVICE_URL,
        notifications: values.NOTIFICATION_SERVICE_URL
    };

    return {
        ...values,
        WEB_ORIGINS: values.WEB_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean),
        services: Object.fromEntries(
            Object.entries(serviceUrls).map(([name, baseUrl]) => [name, baseUrl.replace(/\/$/, "")])
        ),
        rbacServiceUrl: values.RBAC_SERVICE_URL.replace(/\/$/, "")
    };
}

module.exports = { loadConfig };
