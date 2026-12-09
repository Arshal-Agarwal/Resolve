const { AppError } = require("../errors");

function authenticate(verifier) {
    return async (req, res, next) => {
        const match = (req.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
        if (!match) {
            return next(new AppError(401, "AUTH_MISSING_TOKEN", "Authentication is required"));
        }
        try {
            res.locals.auth = await verifier.verify(match[1]);
            return next();
        } catch (error) {
            return next(error);
        }
    };
}

module.exports = { authenticate };
