import type Redis from 'ioredis';
import type { TokenRevocationChecker } from '../../security/auth.types.js';

/**
 * Redis-backed token revocation checker (FR-IAM-06, Authentication contract
 * §3/§15). A revoked access token has a marker at:
 *
 *   session:revoked:{tokenId}
 *
 * Authentication stores markers at `session:revoked:{tokenId}` in the
 * shared Redis instance. Every token consumer checks this same key.
 *
 * Fail-closed: any Redis error propagates to the JWT verifier, which rejects
 * the token — a token whose revocation state cannot be verified is never
 * accepted (Authentication schema §12).
 */
export function createRedisRevocationChecker(redis: Pick<Redis, 'get'>): TokenRevocationChecker {
  return {
    async isRevoked(tokenId) {
      const marker = await redis.get(`session:revoked:${tokenId}`);
      return marker !== null;
    },
    async isTenantSuspended(tenantId) {
      return (await redis.get(`organization:suspended:${tenantId}`)) !== null;
    },
    async isMembershipRevoked(principalId, tenantId) {
      return (
        (await redis.get(`organization:membership-revoked:${principalId}:${tenantId}`)) !== null
      );
    },
  };
}
