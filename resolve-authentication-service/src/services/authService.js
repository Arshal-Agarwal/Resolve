const { fromCode } = require('../errors/AppError');
const organizationClient = require('../clients/organizationClient');
const userTeamClient = require('../clients/userTeamClient');
const tokenService = require('./tokenService');
const { checkLoginRateLimit } = require('./rateLimitService');
const mfaService = require('./mfaService');

/**
 * Password authentication followed by optional TOTP MFA.
 * MFA-enrolled users receive a short-lived challenge instead of JWTs.
 * The access-token contract remains unchanged.
 */
async function login({ email, password, organizationSlug }, requestIp) {
  const rateLimit = await checkLoginRateLimit(email, requestIp);
  if (rateLimit.limited) {
    throw fromCode('AUTH_RATE_LIMITED', 'Too many login attempts. Try again later.', {
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    });
  }

  // Step 1 — resolve tenant (Contract §5 Step 1 / §14.0)
  const org = await organizationClient.findOrganizationBySlug(organizationSlug);
  if (!org || org.status !== 'ACTIVE') {
    throw fromCode('AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  // Step 2 — resolve user within that tenant (§14.1). Lookup existing at
  // all is what gates whether we proceed; its `status` is not used as the
  // disabled/active signal (see note below on why).
  const userLookup = await userTeamClient.lookupUser(org.id, email);
  if (!userLookup) {
    throw fromCode('AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }

  // Step 3 — verify credentials (§14.2).
  //
  // Ambiguity resolution (flagging rather than silently picking): §5's
  // Implementation Notes say "if found and status = ACTIVE, call
  // verify-credentials," which read literally would skip credential
  // checking entirely for a disabled account. But §5's 403 response
  // description explicitly says AUTH_ACCOUNT_DISABLED only applies when
  // "the credentials *were* correct" — which requires actually checking
  // them. verify-credentials' own response includes a `status` field for
  // exactly this reason. So: always call verify-credentials once a user is
  // found, and use *its* status (not the lookup's) as the ACTIVE/disabled
  // signal. This is the only reading that makes both sentences true at once.
  const verification = await userTeamClient.verifyCredentials(userLookup.userId, password);
  if (!verification.valid) {
    throw fromCode('AUTH_INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  if (verification.status !== 'ACTIVE') {
    throw fromCode(
      'AUTH_ACCOUNT_DISABLED',
      'This account has been disabled. Contact your organization administrator.',
    );
  }

  // MFA is optional. Enrolled accounts receive a short-lived challenge and
  // no JWTs until the second factor is verified.
  if (await mfaService.isEnabled(userLookup.userId, org.id)) {
    return mfaService.createChallenge({ userId: userLookup.userId, tenantId: org.id, email });
  }

  return tokenService.issueTokenPair({ userId: userLookup.userId, organizationId: org.id, email });
}

async function isActiveIdentity(userId, organizationId) {
  const [user, organization] = await Promise.all([
    userTeamClient.getUser(userId),
    organizationClient.findOrganizationById(organizationId),
  ]);
  return Boolean(
    user &&
      organization &&
      user.organizationId === organizationId &&
      user.status === 'ACTIVE' &&
      organization.status === 'ACTIVE',
  );
}

/**
 * POST /api/v1/auth/refresh — Contract §6. Rotation: old token invalidated,
 * new pair issued on every use.
 */
async function verifyMfa({ mfaChallengeToken, code }) {
  const identity = await mfaService.verifyChallenge({ token: mfaChallengeToken, code });
  if (!(await isActiveIdentity(identity.userId, identity.tenantId))) {
    throw fromCode('AUTH_ACCOUNT_DISABLED', 'This account has been disabled. Contact your organization administrator.');
  }
  return tokenService.issueTokenPair({
    userId: identity.userId,
    organizationId: identity.tenantId,
    email: identity.email,
  });
}

async function refresh({ refreshToken }) {
  const pair = await tokenService.rotateRefreshToken(
    refreshToken,
    async ({ userId, organizationId, principalId }) => {
      if (!(await isActiveIdentity(userId, organizationId))) return false;
      if (principalId && principalId !== userId) {
        const membership = await organizationClient.findMembership(principalId, organizationId);
        return membership?.profileUserId === userId;
      }
      return true;
    },
  );
  if (!pair) {
    throw fromCode('AUTH_INVALID_REFRESH_TOKEN', 'Refresh token is invalid, expired, or already used.');
  }
  return pair;
}

async function switchOrganization({
  userId,
  principalId,
  currentTenantId,
  currentEmail,
  organizationId,
}) {
  const identityId = principalId || userId;
  if (organizationId === currentTenantId && identityId === userId) {
    if (!(await isActiveIdentity(userId, organizationId))) {
      throw fromCode('AUTH_ACCOUNT_DISABLED', 'This account has been disabled. Contact your organization administrator.');
    }
    return tokenService.issueTokenPair({ userId, organizationId, email: currentEmail });
  }

  const [organization, membership] = await Promise.all([
    organizationClient.findOrganizationById(organizationId),
    organizationClient.findMembership(identityId, organizationId),
  ]);
  if (!organization || organization.status !== 'ACTIVE' || !membership) {
    throw fromCode('AUTH_ORGANIZATION_FORBIDDEN', 'You are not authorized to access this organization.');
  }

  const targetUser = await userTeamClient.getUser(membership.profileUserId);
  if (
    !targetUser ||
    targetUser.organizationId !== organizationId ||
    targetUser.status !== 'ACTIVE' ||
    typeof targetUser.email !== 'string' ||
    targetUser.email.toLowerCase() !== currentEmail.toLowerCase()
  ) {
    throw fromCode('AUTH_ORGANIZATION_FORBIDDEN', 'You are not authorized to access this organization.');
  }

  return tokenService.issueTokenPair({
    userId: targetUser.id,
    organizationId,
    email: targetUser.email,
    principalId: identityId,
  });
}

/**
 * POST /api/v1/auth/logout — Contract §7. `tokenClaims` comes from the
 * authenticate middleware (already signature/exp/revocation-verified).
 */
async function logout(tokenClaims, refreshToken) {
  await tokenService.revokeAccessToken(tokenClaims.tokenId, tokenClaims.exp, tokenClaims.sub);
  if (refreshToken) {
    await tokenService.deleteRefreshToken(refreshToken, tokenClaims.sub);
  }
}

module.exports = { login, verifyMfa, refresh, switchOrganization, logout, isActiveIdentity };
