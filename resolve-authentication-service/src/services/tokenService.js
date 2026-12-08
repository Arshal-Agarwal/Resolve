const { randomUUID } = require('crypto');
const { SignJWT } = require('jose');
const config = require('../config');
const { getSigningKey } = require('../keys/keyManager');
const { getRedisClient } = require('../redis/client');
const redisKeys = require('../redis/keys');
const { getTokenSettings } = require('./tokenSettingsService');

/**
 * Issues a fresh access+refresh pair for an authenticated user.
 * Access token claim shape is frozen — Contract §3 — every other service's
 * authorization logic depends on this exact set of claims.
 *
 * TTL comes from tokenSettingsService, which checks for a per-org override
 * before falling back to the global default - Contract §10's PATCH
 * endpoint only has real effect if issuance actually reads this, rather
 * than always using the flat config value regardless of what's stored.
 */
async function issueTokenPair({ userId, organizationId, email, tokenFamilyId, principalId }) {
  const privateKey = await getSigningKey();
  const { accessTokenTtlSeconds, refreshTokenTtlSeconds } = await getTokenSettings(organizationId);
  const tokenId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const exp = now + accessTokenTtlSeconds;

  const accessToken = await new SignJWT({
    sub: userId,
    tenantId: organizationId,
    email,
    tokenId,
    type: 'access',
    ...(principalId && principalId !== userId ? { principalId } : {}),
  })
    .setProtectedHeader({ alg: 'RS256', kid: config.jwt.kid })
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .setIssuer(config.jwt.issuer)
    .sign(privateKey);

  const refreshTokenId = randomUUID();
  const issuedAt = new Date(now * 1000).toISOString();
  const expiresAt = new Date((now + refreshTokenTtlSeconds) * 1000).toISOString();

  const redis = getRedisClient();
  await redis.set(
    redisKeys.refreshSession(refreshTokenId),
    JSON.stringify({
      userId,
      organizationId,
      ...(principalId && principalId !== userId ? { principalId } : {}),
      email,
      issuedAt,
      expiresAt,
      tokenFamilyId: tokenFamilyId || refreshTokenId,
      status: 'ACTIVE',
      rotatedFrom: null,
    }),
    'EX',
    refreshTokenTtlSeconds,
  );

  // Schema §11 Option A: track this refresh token in the user's session
  // index so a future "invalidate everything for this user" (password
  // reset, admin-forced logout) can find and revoke every active session,
  // not just one this code path happens to already know about. The set's
  // own TTL is refreshed on every new token so it never outlives its
  // longest-lived member by much.
  await redis.sadd(redisKeys.userSessions(userId), refreshTokenId);
  await redis.expire(redisKeys.userSessions(userId), refreshTokenTtlSeconds);
  const familyId = tokenFamilyId || refreshTokenId;
  await redis.sadd(redisKeys.refreshFamily(familyId), refreshTokenId);
  await redis.expire(redisKeys.refreshFamily(familyId), refreshTokenTtlSeconds);
  const familyAccessTokens = redisKeys.refreshFamilyAccessTokens(familyId);
  await redis.hset(familyAccessTokens, tokenId, String(exp));
  await redis.expire(familyAccessTokens, refreshTokenTtlSeconds);
  const accessTokenIds = redisKeys.userAccessTokens(userId);
  await redis.hset(accessTokenIds, tokenId, String(exp));
  const currentAccessIndexTtl = await redis.ttl(accessTokenIds);
  await redis.expire(accessTokenIds, Math.max(currentAccessIndexTtl, accessTokenTtlSeconds));

  return {
    accessToken,
    refreshToken: refreshTokenId,
    tokenType: 'Bearer',
    expiresIn: accessTokenTtlSeconds,
    refreshTokenTtlSeconds,
    user: { id: userId, organizationId, email },
  };
}

/**
 * Rotates a refresh token per Schema §5.1 invariants: the old token is
 * deleted (never reusable after rotation) and a new pair issued, carrying
 * the same tokenFamilyId forward. Returns null if the token is missing or
 * not ACTIVE (caller maps that to AUTH_INVALID_REFRESH_TOKEN). Redis's own
 * TTL already handles the "expired" case by evicting the key.
 */
async function rotateRefreshToken(refreshTokenId, validateSession = async () => true) {
  const redis = getRedisClient();
  const pending = await redis.get(redisKeys.refreshSession(refreshTokenId));
  if (!pending) {
    const reusedFamilyId = await redis.get(redisKeys.refreshReplay(refreshTokenId));
    if (reusedFamilyId) await revokeRefreshFamily(reusedFamilyId);
    return null;
  }
  const pendingSession = JSON.parse(pending);
  if (await redis.get(redisKeys.refreshFamilyRevoked(pendingSession.tokenFamilyId))) {
    await redis.del(redisKeys.refreshSession(refreshTokenId));
    return null;
  }
  const principalId = pendingSession.principalId || pendingSession.userId;
  if (
    (await isOrganizationSuspended(pendingSession.organizationId)) ||
    (await isMembershipRevoked(principalId, pendingSession.organizationId))
  ) {
    await redis.del(redisKeys.refreshSession(refreshTokenId));
    return null;
  }
  if (!(await validateSession(pendingSession))) {
    await invalidateAllUserSessions(pendingSession.userId);
    return null;
  }
  // GETDEL is atomic: read-and-delete in one step. The previous GET-then-DEL
  // let two simultaneous requests carrying the SAME refresh token both read
  // it before either deleted it, so both succeeded - a double-spend that
  // defeats single-use rotation exactly when an attacker races the real user.
  const raw = await redis.getdel(redisKeys.refreshSession(refreshTokenId));
  if (!raw) {
    await revokeRefreshFamily(pendingSession.tokenFamilyId);
    return null;
  }

  const session = JSON.parse(raw);
  if (session.status !== 'ACTIVE') return null;

  await redis.srem(redisKeys.userSessions(session.userId), refreshTokenId);
  const ttl = Math.max(
    1,
    Math.ceil((new Date(session.expiresAt).getTime() - Date.now()) / 1000),
  );
  await redis.set(redisKeys.refreshReplay(refreshTokenId), session.tokenFamilyId, 'EX', ttl);

  return issueTokenPair({
    userId: session.userId,
    organizationId: session.organizationId,
    email: session.email,
    principalId: session.principalId,
    tokenFamilyId: session.tokenFamilyId,
  });
}

async function revokeRefreshFamily(familyId) {
  const redis = getRedisClient();
  const members = await redis.smembers(redisKeys.refreshFamily(familyId));
  const accessTokens = await redis.hgetall(redisKeys.refreshFamilyAccessTokens(familyId));
  const ttl = config.jwt.refreshTokenTtlSeconds;
  await redis.set(redisKeys.refreshFamilyRevoked(familyId), '1', 'EX', ttl);
  const now = Math.floor(Date.now() / 1000);
  for (const [tokenId, expiration] of Object.entries(accessTokens)) {
    const remaining = Number(expiration) - now;
    if (remaining > 0) {
      await redis.set(redisKeys.revokedAccessToken(tokenId), '1', 'EX', remaining);
    }
  }
  for (const id of members) {
    const key = redisKeys.refreshSession(id);
    const raw = await redis.get(key);
    if (raw) {
      const session = JSON.parse(raw);
      await redis.srem(redisKeys.userSessions(session.userId), id);
    }
    await redis.del(key);
  }
  await redis.del(redisKeys.refreshFamily(familyId), redisKeys.refreshFamilyAccessTokens(familyId));
}

/**
 * Revokes an access token (logout) — Schema §5.2. TTL is set to the
 * token's remaining life; there's no reason to remember a revocation past
 * the point the JWT itself would have expired anyway.
 */
async function revokeAccessToken(tokenId, expUnixSeconds, userId) {
  const remaining = Math.max(expUnixSeconds - Math.floor(Date.now() / 1000), 1);
  const redis = getRedisClient();
  await redis.set(redisKeys.revokedAccessToken(tokenId), '1', 'EX', remaining);
  if (userId) await redis.hdel(redisKeys.userAccessTokens(userId), tokenId);
}

/**
 * @param {string} refreshTokenId
 * @param {string} [userId] - when provided (logout passes the caller's own id
 *   from their verified access token), the token is only deleted if it
 *   actually belongs to that user. Without this check any authenticated user
 *   could revoke any other user's refresh session just by submitting its id.
 *   Returns true if a session was deleted.
 */
async function deleteRefreshToken(refreshTokenId, userId) {
  const redis = getRedisClient();
  const key = redisKeys.refreshSession(refreshTokenId);

  if (userId) {
    const raw = await redis.get(key);
    if (!raw) return false;
    const session = JSON.parse(raw);
    if (session.userId !== userId) return false;
    await redis.del(key);
    await redis.srem(redisKeys.userSessions(userId), refreshTokenId);
    await redis.srem(redisKeys.refreshFamily(session.tokenFamilyId), refreshTokenId);
    return true;
  }

  return (await redis.del(key)) > 0;
}

async function isAccessTokenRevoked(tokenId) {
  const value = await getRedisClient().get(redisKeys.revokedAccessToken(tokenId));
  return value !== null;
}

async function isOrganizationSuspended(organizationId) {
  return (await getRedisClient().get(`organization:suspended:${organizationId}`)) !== null;
}

async function isMembershipRevoked(principalId, organizationId) {
  return (
    (await getRedisClient().get(`organization:membership-revoked:${principalId}:${organizationId}`)) !== null
  );
}

/**
 * Schema §11/§12: "Password reset succeeds → Invalidate existing sessions."
 * Previously missing entirely — a reset updated the password but left every
 * other active refresh session valid. Deletes every refresh token this user
 * currently has active, then clears the index itself and marks every
 * unexpired access token in the per-user index as revoked.
 */
async function invalidateAllUserSessions(userId) {
  const redis = getRedisClient();
  const sessionSetKey = redisKeys.userSessions(userId);
  const refreshTokenIds = await redis.smembers(sessionSetKey);

  if (refreshTokenIds.length > 0) {
    await redis.del(...refreshTokenIds.map((id) => redisKeys.refreshSession(id)));
  }
  const accessTokenIds = redisKeys.userAccessTokens(userId);
  const accessTokens = await redis.hgetall(accessTokenIds);
  const now = Math.floor(Date.now() / 1000);
  for (const [tokenId, expiration] of Object.entries(accessTokens)) {
    const remaining = Number(expiration) - now;
    if (remaining > 0) {
      await redis.set(redisKeys.revokedAccessToken(tokenId), '1', 'EX', remaining);
    }
  }
  await redis.del(sessionSetKey, accessTokenIds);
}

module.exports = {
  issueTokenPair,
  rotateRefreshToken,
  revokeAccessToken,
  deleteRefreshToken,
  isAccessTokenRevoked,
  isOrganizationSuspended,
  isMembershipRevoked,
  invalidateAllUserSessions,
  revokeRefreshFamily,
};
