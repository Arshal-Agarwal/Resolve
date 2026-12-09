const Redis = require("ioredis");
const { loadConfig } = require("./config");
const { createApp } = require("./app");
const { createJwtVerifier, createAuthenticate } = require("./auth/jwt");
const { createHttpClient } = require("./services/httpClient");
const { createSearchService } = require("./search/search.service");
const { createAuthorization } = require("./security/authorization");
const { createHealthService } = require("./health/health.service");
const { createDashboardService } = require("./dashboard/dashboard.service");

async function start() {
    const config = loadConfig();
    const redis = new Redis(config.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false
    });
    const verifier = await createJwtVerifier({
        jwksUrl: config.JWT_JWKS_URL,
        issuer: config.JWT_ISSUER,
        redis
    });
    const httpClient = createHttpClient({ timeoutMs: config.UPSTREAM_TIMEOUT_MS });
    const healthService = createHealthService({ config, httpClient });
    const app = createApp({
        config,
        authenticate: createAuthenticate(verifier),
        authorization: createAuthorization({ config, httpClient }),
        searchService: createSearchService({ config, httpClient }),
        dashboardService: createDashboardService({ config, httpClient, healthService }),
        healthService,
        checkRedis: () => redis.ping()
    });
    const server = app.listen(config.PORT, () => {
        console.log(`API Composition Service listening on ${config.PORT}`);
    });

    function shutdown() {
        server.close(() => redis.disconnect());
    }
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
}

if (require.main === module) {
    start().catch((error) => {
        console.error("API Composition Service failed to start", error);
        process.exitCode = 1;
    });
}

module.exports = { start };
