const { jwtVerify } = require('jose');
const config = require('../config');
const { fromCode } = require('../errors/AppError');

async function authenticateOrganizationService(req, res, next) {
  const authorization = req.headers.authorization;
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return next(fromCode('AUTH_INVALID_TOKEN', 'Internal service authentication is required.'));
  }

  try {
    const token = authorization.replace(/^Bearer\s+/i, '').trim();
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(config.dependencies.internalJwtSecret),
      {
        issuer: config.dependencies.internalJwtIssuer,
        algorithms: ['HS256'],
      },
    );
    if (payload.service !== 'organization-service' || payload.type !== 'service') {
      return next(fromCode('AUTH_INVALID_TOKEN', 'Internal service credentials are invalid.'));
    }
    req.serviceName = payload.service;
    return next();
  } catch {
    return next(fromCode('AUTH_INVALID_TOKEN', 'Internal service credentials are invalid.'));
  }
}

module.exports = { authenticateOrganizationService };
