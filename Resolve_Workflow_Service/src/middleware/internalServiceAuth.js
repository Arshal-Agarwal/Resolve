const { jwtVerify } = require("jose");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");
const { timingSafeEqual } = require("node:crypto");

async function authenticateCaseManagement(req, res, next) {
    const match = (req.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
    if (!match) {
        return next(new HttpError(401, "AUTH_MISSING_TOKEN", "Service authentication required"));
    }

    let payload;
    try {
        const key = new TextEncoder().encode(env.internalJwtSecret);
        const verified = await jwtVerify(match[1], key, {
            algorithms: ["HS256"],
            issuer: env.internalJwtIssuer
        });
        payload = verified.payload;
    } catch (error) {
        return next(new HttpError(401, "AUTH_INVALID_TOKEN", "Service authentication required", undefined, { cause: error }));
    }
    if (payload.service !== "case-management-service" || payload.type !== "service") {
        return next(new HttpError(403, "AUTH_FORBIDDEN_SERVICE", "Only Case Management may advance workflow stages"));
    }
    req.serviceName = payload.service;
    return next();
}

function authenticateDocumentService(req, res, next) {
    const provided = Buffer.from(req.get("x-internal-service-token") || "");
    const expected = Buffer.from(env.internalServiceToken);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        return next(new HttpError(401, "AUTH_INVALID_SERVICE", "Service authentication required"));
    }
    req.serviceName = "document-service";
    return next();
}

module.exports = { authenticateCaseManagement, authenticateDocumentService };
