class HttpError extends Error {
    constructor(status, code, message, errors, options = {}) {
        super(message, options);
        this.name = "HttpError";
        this.status = status;
        this.code = code;
        if (errors) {
            this.errors = errors;
        }
    }
}

module.exports = { HttpError };
