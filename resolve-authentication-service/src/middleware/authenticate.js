const { jwtVerify } = require('jose');
const config = require('../config');
const { loadOrGenerateKeys } = require('../keys/keyManager');
const {
  isAccessTokenRevoked,
  isOrganizationSuspended,
  isMembershipRevoked,
} = require('../services/tokenService');
const { fromCode } = require('../errors/AppError');

/**
 * Implements Contract §3's verification algorithm, steps 1-6 (steps 12-13,
 * putting the context into the request and continuing to RBAC, are this
 * middleware's job vs. RBAC Service's respectively — RBAC itself is a
 * separate service, not called here).
 *
 * This service verifies against its OWN key directly (it's the issuer) —
 * it doesn't loop back through its own /.well-known/jwks.json over HTTP.
 * Every OTHER service does fetch+cache that endpoint; this one already has
 * the key in memory.
 */
async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(fromCode('AUTH_INVALID_TOKEN', 'Missing or malformed Authorization header.'));
  }
  const token = header.slice('Bearer '.length);

  let payload;
  try {
    const { publicKey } = await loadOrGenerateKeys();
    ({ payload } = await jwtVerify(token, publicKey, {
      issuer: config.jwt.issuer,
      algorithms: ['RS256'],
    }));
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.tenantId !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.tokenId !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      payload.type !== 'access' ||
      (payload.principalId !== undefined && typeof payload.principalId !== 'string')
    ) {
      return next(fromCode('AUTH_INVALID_TOKEN', 'Access token claims are invalid.'));
    }
  } catch (err) {
    return next(
      fromCode('AUTH_INVALID_TOKEN', 'Access token is missing, malformed, expired, or invalid.', {
        cause: err.message,
      }),
    );
  }

  try {
    if (await isAccessTokenRevoked(payload.tokenId)) {
      return next(fromCode('AUTH_INVALID_TOKEN', 'Token has been revoked.'));
    }
    if (await isOrganizationSuspended(payload.tenantId)) {
      return next(fromCode('ORGANIZATION_INACTIVE', 'Organization is not active.'));
    }
    if (await isMembershipRevoked(payload.principalId || payload.sub, payload.tenantId)) {
      return next(fromCode('ORG_MEMBERSHIP_REVOKED', 'Organization membership is no longer active.'));
    }
  } catch {
    return next(fromCode('DEPENDENCY_UNAVAILABLE', 'Authentication state could not be verified.'));
  }

  req.auth = payload;
  return next();
}

module.exports = authenticate;
