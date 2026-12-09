const crypto = require("node:crypto");
const express = require("express");
const { ApiError } = require("./errors");
const { createSearchRouter } = require("./search/search.routes");

function createApp({ config, authenticate, authorization, searchService, dashboardService, healthService, checkRedis }) {
    const app = express();
    const allowedOrigins = new Set(config.WEB_ORIGINS);
    app.disable("x-powered-by");
    app.use((req, res, next) => {
        req.requestId = req.get("x-request-id") || crypto.randomUUID();
        const origin = req.get("origin");
        if (origin && allowedOrigins.has(origin)) {
            res.setHeader("Access-Control-Allow-Origin", origin);
            res.setHeader("Vary", "Origin");
            res.setHeader("Access-Control-Allow-Credentials", "true");
            res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, X-Idempotency-Key, X-Request-Id, X-Resolve-Client");
            res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        }
        if (req.method === "OPTIONS") {
            return res.sendStatus(origin && allowedOrigins.has(origin) ? 204 : 403);
        }
        return next();
    });
    app.use(express.json({ limit: "100kb" }));

    app.get("/health/live", (_req, res) => res.status(200).json({ status: "ok", service: "api-composition-service" }));
    app.get("/health/ready", async (_req, res) => {
        try {
            await checkRedis();
            return res.status(200).json({ status: "ready", service: "api-composition-service" });
        } catch {
            return res.status(503).json({ status: "not_ready", service: "api-composition-service" });
        }
    });

    app.use("/api/v1/search", createSearchRouter({ authenticate, searchService }));
    const handleDashboardSummary = async (req, res, next) => {
        try {
            await authorization.requirePermission({
                userId: req.userId,
                organizationId: req.organizationId,
                permission: "DASHBOARD_READ"
            });
            return res.status(200).json(await dashboardService.getSummary(req.accessToken));
        } catch (error) {
            return next(error);
        }
    };
    app.get("/api/v1/dashboard/summary", authenticate, handleDashboardSummary);
    app.get("/api/v1/dashboard", authenticate, handleDashboardSummary);
    app.get("/api/v1/health/services", authenticate, async (req, res, next) => {
        try {
            await authorization.requirePermission({
                userId: req.userId,
                organizationId: req.organizationId,
                permission: "DASHBOARD_READ"
            });
            return res.status(200).json(await healthService.getServices());
        } catch (error) {
            return next(error);
        }
    });

    app.use((_req, _res, next) => next(new ApiError(404, "ROUTE_NOT_FOUND", "Route not found")));
    app.use((error, _req, res, _next) => {
        const status = Number.isInteger(error.status) ? error.status : 500;
        const code = error.code || "INTERNAL_ERROR";
        const message = status < 500 ? error.message : "The request could not be completed";
        return res.status(status).json({
            status,
            code,
            message,
            ...(error.details ? { details: error.details } : {}),
            requestId: _req.requestId
        });
    });
    return app;
}

module.exports = { createApp };
