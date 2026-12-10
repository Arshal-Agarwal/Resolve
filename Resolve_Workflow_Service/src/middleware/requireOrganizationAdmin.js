const { isOrganizationAdmin } = require("../security/roleClient");
const { HttpError } = require("../errors/HttpError");

function createRequireOrganizationAdmin(checkOrganizationAdmin) {
    return function requireOrganizationAdmin(req, res, next) {
        Promise.resolve()
            .then(() => checkOrganizationAdmin({
                organizationId: req.organizationId,
                userId: req.userId
            }))
            .then((allowed) => {
                if (!allowed) {
                    return next(new HttpError(
                        403,
                        "ORG_ADMIN_REQUIRED",
                        "Only organization administrators may modify workflow definitions"
                    ));
                }
                return next();
            })
            .catch(next);
    };
}

module.exports = {
    requireOrganizationAdmin: createRequireOrganizationAdmin(isOrganizationAdmin),
    createRequireOrganizationAdmin
};
