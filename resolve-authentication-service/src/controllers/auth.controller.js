const authService = require('../services/authService');
const passwordResetService = require('../services/passwordResetService');
const tokenSettingsService = require('../services/tokenSettingsService');
const mfaService = require('../services/mfaService');
const userTeamClient = require('../clients/userTeamClient');
const organizationClient = require('../clients/organizationClient');
const rbacClient = require('../clients/rbacClient');
const invitationService = require('../services/invitationService');
const {
  respondWithTokenPair,
  refreshTokenFromRequest,
  clearRefreshCookie,
  isBrowserRequest,
} = require('../utils/refreshCookie');

async function login(req, res, next) {
  try {
    const requestIp = req.ip;
    const result = await authService.login(req.body, requestIp);
    if (result.mfaRequired) return res.status(202).json(result);
    return respondWithTokenPair(req, res, result);
  } catch (err) {
    next(err);
  }
}

async function beginMfaEnrollment(req, res, next) {
  try {
    const result = await mfaService.beginEnrollment({
      userId: req.auth.sub,
      tenantId: req.auth.tenantId,
      email: req.auth.email,
    });
    res.status(200).json(result);
  } catch (err) { next(err); }
}

async function confirmMfaEnrollment(req, res, next) {
  try {
    await mfaService.confirmEnrollment({
      userId: req.auth.sub,
      tenantId: req.auth.tenantId,
      code: req.body.code,
    });
    res.status(204).send();
  } catch (err) { next(err); }
}

async function getMfaStatus(req, res, next) {
  try {
    res.status(200).json(await mfaService.status(req.auth.sub, req.auth.tenantId));
  } catch (err) { next(err); }
}

async function verifyMfa(req, res, next) {
  try {
    const result = await authService.verifyMfa(req.body);
    return respondWithTokenPair(req, res, result);
  } catch (err) { next(err); }
}

async function disableMfa(req, res, next) {
  try {
    const verification = await userTeamClient.verifyCredentials(req.auth.sub, req.body.currentPassword);
    if (!verification.valid || verification.status !== 'ACTIVE') {
      const { fromCode } = require('../errors/AppError');
      throw fromCode('AUTH_INVALID_CREDENTIALS', 'Current password is incorrect.');
    }
    await mfaService.verifyCurrentCode({
      userId: req.auth.sub,
      tenantId: req.auth.tenantId,
      code: req.body.code,
    });
    await mfaService.disable({ userId: req.auth.sub, tenantId: req.auth.tenantId });
    res.status(204).send();
  } catch (err) { next(err); }
}

async function refresh(req, res, next) {
  try {
    const refreshToken = refreshTokenFromRequest(req);
    if (!refreshToken) {
      const { fromCode } = require('../errors/AppError');
      throw fromCode('AUTH_INVALID_REFRESH_TOKEN', 'Refresh token is invalid, expired, or already used.');
    }
    const result = await authService.refresh({ refreshToken });
    return respondWithTokenPair(req, res, result);
  } catch (err) {
    if (err.code === 'AUTH_INVALID_REFRESH_TOKEN' && isBrowserRequest(req)) {
      clearRefreshCookie(res);
    }
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    await authService.logout(req.auth, refreshTokenFromRequest(req));
    clearRefreshCookie(res);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

async function createInvitation(req, res, next) {
  try {
    const result = await invitationService.createInvitation({
      userId: req.body.userId,
      organizationId: req.auth.tenantId,
    });
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
}

async function acceptInvitation(req, res, next) {
  try {
    const result = await invitationService.acceptInvitation(req.body);
    return respondWithTokenPair(req, res, result);
  } catch (err) {
    next(err);
  }
}

async function getSession(req, res, next) {
  try {
    const [user, organization] = await Promise.all([
      userTeamClient.getUser(req.auth.sub),
      organizationClient.findOrganizationById(req.auth.tenantId),
    ]);
    if (
      !user ||
      user.organizationId !== req.auth.tenantId ||
      user.status !== 'ACTIVE' ||
      !organization ||
      organization.status !== 'ACTIVE'
    ) {
      const { fromCode } = require('../errors/AppError');
      throw fromCode('AUTH_ACCOUNT_DISABLED', 'This account has been disabled. Contact your organization administrator.');
    }
    const permissions = await rbacClient.getUserPermissions({
      accessToken: req.headers.authorization.slice('Bearer '.length),
      userId: req.auth.sub,
    });
    const memberships = await organizationClient.listMemberships(
      req.auth.principalId || req.auth.sub,
    );
    const organizations = memberships.map((membership) => ({
      id: membership.organization.id,
      name: membership.organization.name,
      slug: membership.organization.slug,
      status: membership.organization.status,
    }));
    if (!organizations.some((item) => item.id === organization.id)) {
      organizations.unshift(organization);
    }
    res.status(200).json({
      user: {
        id: user.id,
        organizationId: user.organizationId,
        email: req.auth.email,
        fullName: user.fullName,
        permissions,
      },
      organizations,
      expiresAt: new Date(req.auth.exp * 1000).toISOString(),
    });
  } catch (err) {
    next(err);
  }
}

async function switchOrganization(req, res, next) {
  try {
    const result = await authService.switchOrganization({
      userId: req.auth.sub,
      principalId: req.auth.principalId,
      currentTenantId: req.auth.tenantId,
      currentEmail: req.auth.email,
      organizationId: req.body.organizationId,
    });
    return respondWithTokenPair(req, res, result);
  } catch (err) {
    next(err);
  }
}

async function requestPasswordReset(req, res, next) {
  try {
    // Always 202, regardless of outcome — anti-enumeration (Contract §8).
    // Errors from downstream services still surface, since those are real
    // outages, not "this account doesn't exist."
    await passwordResetService.requestPasswordReset(req.body, req.ip);
    res.status(202).json({ message: 'If an account with that email exists, a reset link has been sent.' });
  } catch (err) {
    next(err);
  }
}

async function confirmPasswordReset(req, res, next) {
  try {
    await passwordResetService.confirmPasswordReset(req.body);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

async function getTokenSettings(req, res, next) {
  try {
    const settings = await tokenSettingsService.getTokenSettings(req.auth.tenantId);
    res.status(200).json(settings);
  } catch (err) {
    next(err);
  }
}

async function updateTokenSettings(req, res, next) {
  try {
    const settings = await tokenSettingsService.updateAccessTokenTtl(
      req.auth.tenantId,
      req.body.accessTokenTtlSeconds,
    );
    res.status(200).json(settings);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  login,
  beginMfaEnrollment,
  confirmMfaEnrollment,
  getMfaStatus,
  verifyMfa,
  disableMfa,
  refresh,
  logout,
  requestPasswordReset,
  confirmPasswordReset,
  getTokenSettings,
  updateTokenSettings,
  createInvitation,
  acceptInvitation,
  getSession,
  switchOrganization,
};
