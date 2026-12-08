import type Redis from 'ioredis';

const suspendedKey = (organizationId: string) => `organization:suspended:${organizationId}`;
const membershipRevokedKey = (principalUserId: string, organizationId: string) =>
  `organization:membership-revoked:${principalUserId}:${organizationId}`;

export interface TenantAccessStore {
  isOrganizationSuspended(organizationId: string): Promise<boolean>;
  isMembershipRevoked(principalUserId: string, organizationId: string): Promise<boolean>;
  markOrganizationSuspended(organizationId: string): Promise<void>;
  clearOrganizationSuspended(organizationId: string): Promise<void>;
  markMembershipRevoked(principalUserId: string, organizationId: string): Promise<void>;
  clearMembershipRevoked(principalUserId: string, organizationId: string): Promise<void>;
}

export function createTenantAccessStore(
  redis: Pick<Redis, 'get' | 'set' | 'del'>,
): TenantAccessStore {
  return {
    async isOrganizationSuspended(organizationId) {
      return (await redis.get(suspendedKey(organizationId))) !== null;
    },
    async isMembershipRevoked(principalUserId, organizationId) {
      return (await redis.get(membershipRevokedKey(principalUserId, organizationId))) !== null;
    },
    async markOrganizationSuspended(organizationId) {
      await redis.set(suspendedKey(organizationId), '1');
    },
    async clearOrganizationSuspended(organizationId) {
      await redis.del(suspendedKey(organizationId));
    },
    async markMembershipRevoked(principalUserId, organizationId) {
      await redis.set(membershipRevokedKey(principalUserId, organizationId), '1');
    },
    async clearMembershipRevoked(principalUserId, organizationId) {
      await redis.del(membershipRevokedKey(principalUserId, organizationId));
    },
  };
}
