import type Redis from 'ioredis';
import type { TokenRevocationChecker } from '../../security/auth.types.js';

export function createRedisRevocationChecker(
  redis: Pick<Redis, 'get'>,
): TokenRevocationChecker {
  return {
    async isRevoked(tokenId) {
      return (await redis.get(`session:revoked:${tokenId}`)) !== null;
    },
    async isTenantSuspended(tenantId) {
      return (await redis.get(`organization:suspended:${tenantId}`)) !== null;
    },
    async isMembershipRevoked(principalId, tenantId) {
      return (await redis.get(`organization:membership-revoked:${principalId}:${tenantId}`)) !== null;
    },
  };
}
