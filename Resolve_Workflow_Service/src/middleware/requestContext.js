const { randomUUID } = require("node:crypto");

function requestContext(req, res, next) {
    req.requestId = req.get("x-request-id") || randomUUID();
    req.traceId = req.get("x-b3-traceid") || randomUUID();
    res.set("x-request-id", req.requestId);
    res.set("x-trace-id", req.traceId);
    next();
}

module.exports = { requestContext };
