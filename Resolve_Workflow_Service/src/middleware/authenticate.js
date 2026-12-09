const env = require("../config/env");
const { authenticateAccessToken } = require("../security/accessToken");
const { getUserPermissions } = require("../security/rbacClient");
const { HttpError } = require("../errors/HttpError");

function createAuthenticate({ authenticateToken, getPermissions }) {
    return function authenticate(req, res, next) {
        return authenticateToken(req, res, (error) => {
            if (error) {
                return next(error);
            }
            Promise.resolve(getPermissions(req.accessToken, req.userId, req.organizationId))
                .then((permissions) => {
                    req.permissions = permissions;
                    next();
                })
                .catch(next);
        });
    };
}

const authenticate = createAuthenticate({
    authenticateToken: authenticateAccessToken,
    getPermissions: getUserPermissions
});

function authorize(permission) {
    return (req, res, next) => {
        if (req.permissions && req.permissions.includes(permission)) {
            return next();
        }
        return next(new HttpError(403, "AUTHZ_FORBIDDEN", `Missing required permission: ${permission}`));
    };
}

module.exports = { authenticate, authorize, createAuthenticate };
