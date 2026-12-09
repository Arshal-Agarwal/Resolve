const { jwtVerify } = require('jose');
const config = require('../config');
const { fromCode } = require('../errors/AppError');

async function caseAssignmentAuth(req, res, next) {
  const authorization = req.headers.authorization;
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return next(fromCode('AUTHZ_INVALID_TOKEN', 'Internal service authentication is required.'));
  }
  try {
    const token = authorization.replace(/^Bearer\s+/i, '').trim();
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(config.auth.internalJwtSecret),
      { issuer: config.auth.internalJwtIssuer, algorithms: ['HS256'] },
    );
    if (!['case-management-service', 'workflow-service'].includes(payload.service) ||
        payload.type !== 'service') {
      return next(fromCode('AUTHZ_INVALID_TOKEN', 'Internal service credentials are invalid.'));
    }
    return next();
  } catch {
    return next(fromCode('AUTHZ_INVALID_TOKEN', 'Internal service credentials are invalid.'));
  }
}

module.exports = caseAssignmentAuth;
