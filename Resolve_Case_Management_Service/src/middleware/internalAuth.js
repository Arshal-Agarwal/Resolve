const { timingSafeEqual } = require("node:crypto");
const env = require("../config/env");
const { HttpError } = require("../errors/HttpError");

function internalAuth(req, res, next) {
    const token = req.get("x-internal-service-token") || "";
    const provided = Buffer.from(token);
    const expected = Buffer.from(env.internalServiceToken);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        return next(new HttpError(401, "AUTH_INVALID_SERVICE_TOKEN", "Missing or invalid internal service credential"));
    }
    return next();
}

module.exports = { internalAuth };
