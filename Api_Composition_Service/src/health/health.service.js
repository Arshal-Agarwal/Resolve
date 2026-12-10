function createHealthService({ config, httpClient }) {
    return {
        async getServices() {
            const entries = Object.entries(config.services);
            const services = await Promise.all(entries.map(async ([name, baseUrl]) => {
                try {
                    const response = await httpClient.getJson(`${baseUrl}/health/ready`, {
                        timeout: config.HEALTH_TIMEOUT_MS
                    });
                    return {
                        name,
                        status: response.status === "ready" ? "operational" : "degraded"
                    };
                } catch (error) {
                    return {
                        name,
                        status: error.upstreamStatus === 503 ? "degraded" : "unavailable",
                        failureReason: Number.isSafeInteger(error.upstreamStatus)
                            ? "upstream_error"
                            : error.code === "UPSTREAM_INVALID_RESPONSE"
                                ? "invalid_response"
                                : "unavailable",
                        ...(Number.isSafeInteger(error.upstreamStatus)
                            ? { upstreamStatus: error.upstreamStatus }
                            : {})
                    };
                }
            }));
            return {
                checkedAt: new Date().toISOString(),
                services,
                complete: services.every((service) => service.status === "operational")
            };
        }
    };
}

module.exports = { createHealthService };
