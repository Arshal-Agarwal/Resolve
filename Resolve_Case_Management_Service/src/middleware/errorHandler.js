const { HttpError } = require("../errors/HttpError");

function errorHandler(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    const parserError = error && error.type === "entity.parse.failed";
    const oversizedBody = error && error.type === "entity.too.large";
    const status = error instanceof HttpError ? error.status :
        parserError ? 400 : oversizedBody ? 413 : 500;
    const body = {
        timestamp: new Date().toISOString(),
        status,
        code: error instanceof HttpError ? error.code :
            parserError ? "INVALID_JSON" : oversizedBody ? "REQUEST_TOO_LARGE" : "INTERNAL_ERROR",
        message: error instanceof HttpError ? error.message :
            parserError ? "Request body must contain valid JSON" :
                oversizedBody ? "Request body exceeds the allowed size" : "An unexpected error occurred",
        path: (req.originalUrl || req.url || "").split("?")[0],
        requestId: req.requestId,
        traceId: req.traceId
    };
    if (Array.isArray(error.errors)) {
        body.errors = error.errors;
    }
    if (error.currentVersion !== undefined) {
        body.currentVersion = error.currentVersion;
    }
    if (status >= 500) {
        console.error("Case Management request failed", {
            requestId: req.requestId,
            traceId: req.traceId,
            error
        });
    }
    return res.status(status).json(body);
}

module.exports = { HttpError, errorHandler };
