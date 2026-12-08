const { randomUUID } = require('crypto');
const { fromCode } = require('../errors/AppError');
const config = require('../config');
const userTeamClient = require('../clients/userTeamClient');
const emailService = require('./emailService');
const tokenService = require('./tokenService');
const { getRedisClient } = require('../redis/client');
const redisKeys = require('../redis/keys');
const { isActiveIdentity } = require('./authService');

async function createInvitation({ userId, organizationId }) {
  const user = await userTeamClient.getUser(userId);
  if (!user || user.organizationId !== organizationId) {
    throw fromCode('AUTH_INVALID_CREDENTIALS', 'User does not belong to this organization.');
  }
  if (user.status !== 'ACTIVE') {
    throw fromCode('AUTH_ACCOUNT_DISABLED', 'Disabled users cannot be invited.');
  }

  const redis = getRedisClient();
  const userTokenKey = redisKeys.invitationForUser(userId);
  const previous = await redis.get(userTokenKey);
  if (previous) await redis.del(redisKeys.invitationToken(previous));

  const token = randomUUID();
  const ttl = config.invitation.tokenTtlSeconds;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const record = JSON.stringify({ userId, organizationId, email: user.email, expiresAt });
  await redis.set(redisKeys.invitationToken(token), record, 'EX', ttl);
  await redis.set(userTokenKey, token, 'EX', ttl);

  const link = new URL('/set-password', config.web.baseUrl);
  link.searchParams.set('token', token);
  const delivery = await emailService.sendInvitation(user.email, user.fullName, link.toString());
  return { status: delivery.status, expiresIn: ttl };
}

async function acceptInvitation({ invitationToken, newPassword }) {
  const redis = getRedisClient();
  const key = redisKeys.invitationToken(invitationToken);
  const raw = await redis.getdel(key);
  if (!raw) throw fromCode('AUTH_INVITATION_INVALID', 'Invitation is invalid, expired, or already used.');

  const invitation = JSON.parse(raw);
  const userTokenKey = redisKeys.invitationForUser(invitation.userId);
  if ((await redis.get(userTokenKey)) !== invitationToken) {
    throw fromCode('AUTH_INVITATION_INVALID', 'Invitation is invalid, expired, or already used.');
  }

  try {
    if (!(await isActiveIdentity(invitation.userId, invitation.organizationId))) {
      await redis.del(userTokenKey);
      throw fromCode('AUTH_ACCOUNT_DISABLED', 'This account has been disabled. Contact your organization administrator.');
    }
    await userTeamClient.updatePasswordHash(invitation.userId, newPassword);
    await redis.del(userTokenKey);
    return tokenService.issueTokenPair({
      userId: invitation.userId,
      organizationId: invitation.organizationId,
      email: invitation.email,
    });
  } catch (err) {
    const remaining = Math.ceil((new Date(invitation.expiresAt).getTime() - Date.now()) / 1000);
    if (remaining > 0) {
      await redis.set(key, raw, 'EX', remaining, 'NX');
    }
    throw err;
  }
}

module.exports = { createInvitation, acceptInvitation };
