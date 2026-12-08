class HttpError extends Error {
    constructor(status, code, message, errors, options = {}) {
        super(message, options);
        this.name = "HttpError";
        this.status = status;
        this.code = code;
        if (errors) {
            this.errors = errors;
        }
        if (options.currentVersion !== undefined) {
            this.currentVersion = options.currentVersion;
        }
    }
}

module.exports = { HttpError };
