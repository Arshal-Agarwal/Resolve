const { AppError } = require("../errors/AppError");

function errorHandler(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof AppError) {
        return res.status(error.status).json({
            status: error.status,
            code: error.code,
            message: error.message,
            path: req.path
        });
    }

    if (error && error.name === "MulterError") {
        if (error.code === "LIMIT_FILE_SIZE") {
            return res.status(400).json({
                status: 400,
                code: "DOCUMENT_FILE_TOO_LARGE",
                message: "Request validation failed",
                path: req.path,
                errors: [{ field: "file", code: "FILE_TOO_LARGE", message: "file exceeds the maximum upload size" }]
            });
        }
        return res.status(400).json({
            status: 400,
            code: "DOCUMENT_VALIDATION_ERROR",
            message: "Request validation failed",
            path: req.path
        });
    }

    console.error("Document Service request failed", {
        path: req.path,
        message: error && error.message
    });
    return res.status(500).json({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
        path: req.path
    });
}

module.exports = { errorHandler };
