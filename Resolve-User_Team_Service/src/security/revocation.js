const Redis = require('ioredis');

let client;

function getRedisClient() {
  if (!client) {
    if (!process.env.REDIS_URL) throw new Error('REDIS_URL is required for token revocation checks');
    client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
  }
  return client;
}

async function isAccessTokenRevoked(tokenId) {
  return (await getRedisClient().get(`session:revoked:${tokenId}`)) !== null;
}

async function isOrganizationSuspended(organizationId) {
  return (await getRedisClient().get(`organization:suspended:${organizationId}`)) !== null;
}

async function isMembershipRevoked(principalId, organizationId) {
  return (
    (await getRedisClient().get(`organization:membership-revoked:${principalId}:${organizationId}`)) !== null
  );
}

async function checkRevocationStore() {
  await getRedisClient().ping();
}

async function closeRevocationStore() {
  if (client) {
    await client.quit();
    client = null;
  }
}

module.exports = {
  isAccessTokenRevoked,
  isOrganizationSuspended,
  isMembershipRevoked,
  checkRevocationStore,
  closeRevocationStore,
};
