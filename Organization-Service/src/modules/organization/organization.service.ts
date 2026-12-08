import { AppError } from '../../shared/errors.js';
import type { AuthContext, AuthorizationService } from '../../security/auth.types.js';
import type { OrganizationRepository } from './organization.repository.js';
import type {
  OrganizationIdentityLookup,
  OrganizationProvisioner,
} from './organization.integrations.js';
import type { TenantAccessStore } from '../../infrastructure/redis/tenant-access.js';
import type {
  CreateOrganizationInput,
  ListOrganizationsInput,
  Organization,
  OrganizationMembership,
  OrganizationMembershipView,
  OrganizationListResult,
  OrganizationStatus,
  UpdateOrganizationInput,
} from './organization.types.js';

/**
 * MySQL enforces slug uniqueness; Prisma surfaces the violation as a
 * `PrismaClientKnownRequestError` with code `P2002`. Matching is duck-typed on
 * the code so repository test doubles can exercise the same path deterministically
 * and app-level handling never depends on Prisma's class hierarchy.
 */
function isUniqueConstraintError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? (error as { code: unknown }).code
      : undefined;
  return code === 'P2002';
}

const forbiddenError = (message: string) => new AppError(403, 'ORG_FORBIDDEN', message);

export interface OrganizationServiceIntegrations {
  provisioner: OrganizationProvisioner;
  identities: OrganizationIdentityLookup;
  tenantAccess: TenantAccessStore;
}

/**
 * Tenant-scoped public organization service.
 *
 * The authorization boundary is a constructor dependency, not a controller
 * concern: every public operation requires the authenticated actor, and the
 * service refuses to run without an explicit authorization decision. A future
 * public endpoint therefore cannot reach organization data without going
 * through `requireSystemAdministrator` / `requireOwnTenant` below — the tenant
 * isolation rule (`JWT tenantId === organizations.id`, FR-TEN-04) is enforced
 * by construction rather than by remembering to call a guard.
 *
 * Internal service-to-service lookups deliberately live in
 * `InternalOrganizationService`, which has no access to an actor and is only
 * wired into the `/internal/v1` router behind internal authentication.
 */
export class OrganizationService {
  constructor(
    private readonly repository: OrganizationRepository,
    private readonly authorization: AuthorizationService,
    private readonly integrations: OrganizationServiceIntegrations,
  ) {}

  private async requirePermission(
    actor: AuthContext,
    permission: string,
    message: string,
  ): Promise<void> {
    if (!(await this.authorization.hasPermission(actor, permission))) {
      throw forbiddenError(message);
    }
  }

  private async provisionFirstAdministrator(
    organizationId: string,
    actor: AuthContext,
  ): Promise<Organization> {
    const email = await this.repository.getInitialAdministratorEmail(organizationId);
    if (!email) {
      throw new AppError(409, 'ORG_PROVISIONING_COMPLETE', 'Organization provisioning is already complete');
    }

    try {
      const administrator = await this.integrations.provisioner.provisionInitialAdmin({
        organizationId,
        email,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
      await this.repository.upsertMembership({
        principalUserId: administrator.profileUserId,
        organizationId,
        profileUserId: administrator.profileUserId,
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
      return await this.repository.completeProvisioning(organizationId, {
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
    } catch (error) {
      await this.repository.markProvisioningFailed(organizationId, {
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
      if (error instanceof AppError && error.statusCode === 503) throw error;
      throw new AppError(
        503,
        'ORG_ADMIN_PROVISIONING_FAILED',
        'The organization was created, but its initial administrator could not be provisioned. Retry provisioning.',
      );
    }
  }

  async createOrganization(
    input: CreateOrganizationInput,
    actor: AuthContext,
  ): Promise<Organization> {
    await this.requirePermission(actor, 'ORG_CREATE', 'Only Platform Administrators may create organizations');

    if (await this.repository.existsBySlug(input.slug)) {
      throw new AppError(409, 'ORG_SLUG_TAKEN', 'Organization slug is already in use');
    }

    try {
      const organization = await this.repository.create(input, {
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
      if (organization.provisioningStatus === 'COMPLETE') return organization;
      return await this.provisionFirstAdministrator(organization.id, actor);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(409, 'ORG_SLUG_TAKEN', 'Organization slug is already in use');
      }
      throw error;
    }
  }

  /**
   * Organization contract §2.2: readable by a System Administrator, or by an
   * authenticated user whose JWT `tenantId` claim equals the requested id.
   */
  async getOrganization(id: string, actor: AuthContext): Promise<Organization> {
    if (actor.tenantId !== id) {
      await this.requirePermission(
        actor,
        'ORG_READ_ALL',
        'Caller may only read organizations they are authorized to access',
      );
    }
    return this.findByIdOrThrow(id);
  }

  async listOrganizations(
    input: ListOrganizationsInput,
    actor: AuthContext,
  ): Promise<OrganizationListResult> {
    await this.requirePermission(actor, 'ORG_LIST', 'Only Platform Administrators may list organizations');
    return this.repository.list(input);
  }

  async updateOrganization(
    id: string,
    input: UpdateOrganizationInput,
    actor: AuthContext,
  ): Promise<Organization> {
    await this.requirePermission(
      actor,
      actor.tenantId === id ? 'ORG_UPDATE' : 'ORG_UPDATE_ALL',
      'Caller may only update organizations they are authorized to manage',
    );
    await this.findByIdOrThrow(id);

    if (input.slug && (await this.repository.existsBySlug(input.slug, id))) {
      throw new AppError(409, 'ORG_SLUG_TAKEN', 'Organization slug is already in use');
    }

    try {
      return await this.repository.update(id, input, {
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(409, 'ORG_SLUG_TAKEN', 'Organization slug is already in use');
      }
      throw error;
    }
  }

  async updateOrganizationStatus(
    id: string,
    status: OrganizationStatus,
    actor: AuthContext,
  ): Promise<Organization> {
    await this.requirePermission(actor, 'ORG_SUSPEND', 'Only Platform Administrators may change organization status');
    await this.findByIdOrThrow(id);
    if (status === 'ACTIVE') {
      const provisioningStatus = await this.repository.getProvisioningStatus(id);
      if (provisioningStatus !== 'COMPLETE') {
        throw new AppError(
          409,
          'ORG_PROVISIONING_INCOMPLETE',
          'An organization cannot be reactivated until initial administrator provisioning is complete',
        );
      }
    }
    if (status === 'SUSPENDED') {
      await this.integrations.tenantAccess.markOrganizationSuspended(id);
      try {
        return await this.repository.updateStatus(id, status, {
          actorId: actor.userId,
          requestId: actor.requestId,
          traceId: actor.traceId,
        });
      } catch (error) {
        await this.integrations.tenantAccess.clearOrganizationSuspended(id);
        throw error;
      }
    }
    const organization = await this.repository.updateStatus(id, status, {
      actorId: actor.userId,
      requestId: actor.requestId,
      traceId: actor.traceId,
    });
    await this.integrations.tenantAccess.clearOrganizationSuspended(id);
    return organization;
  }

  async retryInitialAdministratorProvisioning(
    id: string,
    actor: AuthContext,
  ): Promise<Organization> {
    await this.requirePermission(actor, 'ORG_CREATE', 'Only Platform Administrators may retry provisioning');
    await this.findByIdOrThrow(id);
    return this.provisionFirstAdministrator(id, actor);
  }

  async createMembership(
    organizationId: string,
    input: { principalUserId: string; profileUserId: string },
    actor: AuthContext,
  ): Promise<OrganizationMembership> {
    if (actor.tenantId !== organizationId) {
      throw forbiddenError('Only an administrator of the target organization may grant membership');
    }
    await this.requirePermission(
      actor,
      'ORG_MEMBERSHIP_MANAGE',
      'Caller may not manage organization memberships',
    );

    const [principal, profile] = await Promise.all([
      this.integrations.identities.getUser(input.principalUserId),
      this.integrations.identities.getUser(input.profileUserId),
    ]);
    if (
      !principal ||
      !profile ||
      profile.organizationId !== organizationId ||
      principal.status !== 'ACTIVE' ||
      profile.status !== 'ACTIVE' ||
      principal.email.toLowerCase() !== profile.email.toLowerCase()
    ) {
      throw new AppError(
        422,
        'ORG_MEMBERSHIP_INVALID',
        'The user profiles must be active and have the same verified email address',
      );
    }

    const membership = await this.repository.upsertMembership({
      principalUserId: input.principalUserId,
      organizationId,
      profileUserId: input.profileUserId,
      actorId: actor.userId,
      requestId: actor.requestId,
      traceId: actor.traceId,
    });
    await this.integrations.tenantAccess.clearMembershipRevoked(input.principalUserId, organizationId);
    return membership;
  }

  async revokeMembership(
    organizationId: string,
    principalUserId: string,
    actor: AuthContext,
  ): Promise<void> {
    if (actor.tenantId !== organizationId) {
      throw forbiddenError('Only an administrator of the target organization may revoke membership');
    }
    await this.requirePermission(
      actor,
      'ORG_MEMBERSHIP_MANAGE',
      'Caller may not manage organization memberships',
    );
    await this.integrations.tenantAccess.markMembershipRevoked(principalUserId, organizationId);
    let removed: boolean;
    try {
      removed = await this.repository.revokeMembership({
        principalUserId,
        organizationId,
        actorId: actor.userId,
        requestId: actor.requestId,
        traceId: actor.traceId,
      });
    } catch (error) {
      await this.integrations.tenantAccess.clearMembershipRevoked(principalUserId, organizationId);
      throw error;
    }
    if (!removed) {
      await this.integrations.tenantAccess.clearMembershipRevoked(principalUserId, organizationId);
      throw new AppError(404, 'ORG_MEMBERSHIP_NOT_FOUND', 'Organization membership not found');
    }
  }

  private async findByIdOrThrow(id: string): Promise<Organization> {
    const organization = await this.repository.findById(id);
    if (!organization) {
      throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
    }
    return organization;
  }
}

/**
 * Service-to-service lookups (Organization contract §3.3/§3.4). These have no
 * caller tenant context by design: the caller is another Resolve service
 * resolving a tenant id/slug, and access is gated by internal service
 * authentication at the transport boundary instead of by a tenant actor.
 */
export class InternalOrganizationService {
  constructor(private readonly repository: OrganizationRepository) {}

  async getById(id: string): Promise<Organization> {
    const organization = await this.repository.findById(id);
    if (!organization) {
      throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
    }
    return organization;
  }

  /**
   * Returns the organization regardless of status: the Authentication Service
   * must receive a `SUSPENDED` tenant so it can reject the login with a generic
   * anti-enumeration error (Authentication contract §14.0).
   */
  async getBySlug(slug: string): Promise<Organization> {
    const organization = await this.repository.findBySlug(slug);
    if (!organization) {
      throw new AppError(404, 'ORG_NOT_FOUND', 'Organization not found');
    }
    return organization;
  }

  async getMembership(principalUserId: string, organizationId: string) {
    return this.repository.findMembership(principalUserId, organizationId);
  }

  async listMemberships(principalUserId: string): Promise<OrganizationMembershipView[]> {
    return this.repository.listMemberships(principalUserId);
  }
}
