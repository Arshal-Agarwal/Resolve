class AppError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);
    const status = Number.isInteger(error.status) ? error.status : 500;
    const code = typeof error.code === "string" ? error.code : "INTERNAL_SERVER_ERROR";
    const message = status === 500 ? "An unexpected error occurred" : error.message;
    return res.status(status).json({ error: { code, message } });
}

module.exports = { AppError, errorHandler };
