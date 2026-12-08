const { createJwtVerifier } = require('../security/jwt');
const {
  isAccessTokenRevoked,
  isOrganizationSuspended,
  isMembershipRevoked,
} = require('../security/revocation');
const rbacClient = require('../security/rbacClient');
const { HttpError } = require('./errorHandler');
const verifier = createJwtVerifier(process.env.JWT_SECRET, process.env.JWT_ISSUER);
const DEFAULT_TEST_PERMISSIONS = ['USER_CREATE', 'USER_READ', 'USER_UPDATE', 'USER_ARCHIVE', 'TEAM_MANAGE', 'TEAM_READ'];
async function authenticate(req, res, next) {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_AUTH_BYPASS === 'true') {
    req.organizationId = req.get('x-test-organization-id') || '11111111-1111-1111-1111-111111111111';
    req.userId = req.get('x-test-user-id') || '00000000-0000-4000-8000-000000000001';
    const permissions = req.get('x-test-permissions');
    req.permissions = permissions === undefined ? DEFAULT_TEST_PERMISSIONS : permissions.split(',').map((p) => p.trim()).filter(Boolean);
    return next();
  }
  const match = (req.header('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  if (!match) return next(new HttpError(401, 'AUTH_MISSING_TOKEN', 'Authentication required'));
  try {
    const auth = await verifier.verify(match[1]);
    if (await isAccessTokenRevoked(auth.tokenId)) {
      return next(new HttpError(401, 'AUTH_MISSING_TOKEN', 'Authentication token has been revoked'));
    }
    if (await isOrganizationSuspended(auth.tenantId)) {
      return next(new HttpError(409, 'ORGANIZATION_INACTIVE', 'Organization is not active'));
    }
    if (await isMembershipRevoked(auth.principalId || auth.userId, auth.tenantId)) {
      return next(new HttpError(403, 'ORG_MEMBERSHIP_REVOKED', 'Organization membership is no longer active'));
    }
    let permissions;
    try {
      permissions = await rbacClient.getUserPermissions(match[1], auth.userId, auth.tenantId);
    } catch (err) {
      return next(err);
    }
    req.organizationId = auth.tenantId;
    req.userId = auth.userId;
    req.permissions = permissions;
    return next();
  } catch (err) {
    if (
      err.code === 'ECONNREFUSED' ||
      err.name === 'MaxRetriesPerRequestError' ||
      /Connection is closed/.test(err.message || '')
    ) {
      return next(new HttpError(503, 'AUTH_STATE_UNAVAILABLE', 'Authentication state could not be verified'));
    }
    if (
      err.name === 'JWKSTimeout' ||
      err.code === 'ERR_JWKS_TIMEOUT' ||
      ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN'].includes(err.code)
    ) {
      return next(new HttpError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication signing keys are unavailable'));
    }
    return next(new HttpError(401, 'AUTH_MISSING_TOKEN', 'Authentication token is invalid'));
  }
}
module.exports = { authenticate };