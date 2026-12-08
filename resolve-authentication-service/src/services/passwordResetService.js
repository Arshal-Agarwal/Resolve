const { randomUUID } = require('crypto');
const { fromCode } = require('../errors/AppError');
const organizationClient = require('../clients/organizationClient');
const userTeamClient = require('../clients/userTeamClient');
const config = require('../config');
const logger = require('../utils/logger');
const { getRedisClient } = require('../redis/client');
const redisKeys = require('../redis/keys');
const { checkPasswordResetRateLimit } = require('./rateLimitService');
const { invalidateAllUserSessions } = require('./tokenService');
const emailService = require('./emailService');

async function requestPasswordReset({ email, organizationSlug }, requestIp) {
  const rateLimit = await checkPasswordResetRateLimit(email, requestIp);
  if (rateLimit.limited) {
    throw fromCode('AUTH_RATE_LIMITED', 'Too many password reset attempts. Try again later.', {
      retryAfterSeconds: rateLimit.retryAfterSeconds,
    });
  }

  const org = await organizationClient.findOrganizationBySlug(organizationSlug);
  if (!org || org.status !== 'ACTIVE') return;

  const userLookup = await userTeamClient.lookupUser(org.id, email);
  if (!userLookup) return;

  const resetToken = randomUUID();
  const expiresAt = new Date(Date.now() + config.passwordReset.tokenTtlSeconds * 1000).toISOString();
  await getRedisClient().set(
    redisKeys.passwordResetToken(resetToken),
    JSON.stringify({ userId: userLookup.userId, organizationId: org.id, expiresAt }),
    'EX',
    config.passwordReset.tokenTtlSeconds,
  );

  const link = new URL('/reset-password', config.web.baseUrl);
  link.searchParams.set('token', resetToken);
  try {
    const delivery = await emailService.sendPasswordReset(email, link.toString());
    logger.info({ email, deliveryStatus: delivery.status }, 'Password reset email accepted for delivery');
  } catch (err) {
    logger.error({ err, email, deliveryStatus: 'failed' }, 'Password reset email delivery failed');
  }
}

async function confirmPasswordReset({ resetToken, newPassword }) {
  const redis = getRedisClient();
  const key = redisKeys.passwordResetToken(resetToken);
  const raw = await redis.getdel(key);
  if (!raw) {
    throw fromCode('AUTH_RESET_TOKEN_INVALID', 'Reset token is invalid or has expired.');
  }

  const reset = JSON.parse(raw);
  try {
    await userTeamClient.updatePasswordHash(reset.userId, newPassword);
    await invalidateAllUserSessions(reset.userId);
  } catch (err) {
    const remaining = Math.ceil((new Date(reset.expiresAt).getTime() - Date.now()) / 1000);
    if (remaining > 0) await redis.set(key, raw, 'EX', remaining, 'NX');
    throw err;
  }
}

module.exports = { requestPasswordReset, confirmPasswordReset };
