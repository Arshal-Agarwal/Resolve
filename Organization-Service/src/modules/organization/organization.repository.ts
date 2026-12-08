import type { Organization as PrismaOrganization, PrismaClient } from '@prisma/client';
import type {
  CreateOrganizationInput,
  ListOrganizationsInput,
  Organization,
  OrganizationMembership,
  OrganizationMembershipView,
  OrganizationListResult,
  OrganizationProvisioningStatus,
  OrganizationStatus,
  OrganizationSort,
  UpdateOrganizationInput,
} from './organization.types.js';
import {
  enqueueOrganizationAuditEvent,
  type OrganizationAuditContext,
} from './organization.audit.js';

export interface OrganizationRepository {
  create(input: CreateOrganizationInput, audit: OrganizationAuditContext): Promise<Organization>;
  findById(id: string): Promise<Organization | null>;
  findBySlug(slug: string): Promise<Organization | null>;
  existsBySlug(slug: string, excludeId?: string): Promise<boolean>;
  update(id: string, input: UpdateOrganizationInput, audit: OrganizationAuditContext): Promise<Organization>;
  updateStatus(
    id: string,
    status: OrganizationStatus,
    audit: OrganizationAuditContext,
  ): Promise<Organization>;
  list(input: ListOrganizationsInput): Promise<OrganizationListResult>;
  getInitialAdministratorEmail(id: string): Promise<string | null>;
  getProvisioningStatus(id: string): Promise<OrganizationProvisioningStatus>;
  markProvisioningFailed(id: string, audit: OrganizationAuditContext): Promise<void>;
  completeProvisioning(
    id: string,
    audit: OrganizationAuditContext,
  ): Promise<Organization>;
  upsertMembership(input: {
    principalUserId: string;
    organizationId: string;
    profileUserId: string;
    actorId: string;
    requestId?: string;
    traceId?: string;
  }): Promise<OrganizationMembership>;
  revokeMembership(input: {
    principalUserId: string;
    organizationId: string;
    actorId: string;
    requestId?: string;
    traceId?: string;
  }): Promise<boolean>;
  findMembership(principalUserId: string, organizationId: string): Promise<{
    profileUserId: string;
    organization: Organization;
  } | null>;
  listMemberships(principalUserId: string): Promise<OrganizationMembershipView[]>;
}

function toOrganization(record: PrismaOrganization): Organization {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    status: record.status as OrganizationStatus,
    provisioningStatus: record.provisioningStatus as OrganizationProvisioningStatus,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toOrderBy(sort: OrganizationSort): Record<string, 'asc' | 'desc'> {
  return { [sort.field]: sort.direction };
}

export function createOrganizationRepository(client: PrismaClient): OrganizationRepository {
  return {
    async create(input, audit) {
      return client.$transaction(async (transaction) => {
        const record = await transaction.organization.create({
          data: {
            name: input.name,
            slug: input.slug,
            status: 'SUSPENDED',
            provisioningStatus: 'PENDING',
            initialAdminEmail: input.initialAdministratorEmail,
          },
        });
        await enqueueOrganizationAuditEvent(transaction, {
          organizationId: record.id,
          actorId: audit.actorId,
          resourceId: record.id,
          eventType: 'OrganizationCreated',
          metadata: { organizationId: record.id, name: record.name, slug: record.slug },
          requestId: audit.requestId,
          traceId: audit.traceId,
        });
        return toOrganization(record);
      });
    },

    async findById(id) {
      const record = await client.organization.findUnique({ where: { id } });
      return record ? toOrganization(record) : null;
    },

    async findBySlug(slug) {
      const record = await client.organization.findUnique({ where: { slug } });
      return record ? toOrganization(record) : null;
    },

    async existsBySlug(slug, excludeId) {
      const record = await client.organization.findFirst({
        where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) },
        select: { id: true },
      });
      return record !== null;
    },

    async update(id, input, audit) {
      return client.$transaction(async (transaction) => {
        const record = await transaction.organization.update({ where: { id }, data: input });
        await enqueueOrganizationAuditEvent(transaction, {
          organizationId: id,
          actorId: audit.actorId,
          resourceId: id,
          eventType: 'OrganizationUpdated',
          metadata: {
            organizationId: id,
            changedFields: Object.keys(input),
          },
          requestId: audit.requestId,
          traceId: audit.traceId,
        });
        return toOrganization(record);
      });
    },

    async updateStatus(id, status, audit) {
      return client.$transaction(async (transaction) => {
        const previous = await transaction.organization.findUniqueOrThrow({
          where: { id },
          select: { status: true },
        });
        const record = await transaction.organization.update({ where: { id }, data: { status } });
        if (previous.status !== status) {
          await enqueueOrganizationAuditEvent(transaction, {
            organizationId: id,
            actorId: audit.actorId,
            resourceId: id,
            eventType: 'OrganizationStatusChanged',
            metadata: {
              organizationId: id,
              previousStatus: previous.status,
              newStatus: status,
            },
            requestId: audit.requestId,
            traceId: audit.traceId,
          });
        }
        return toOrganization(record);
      });
    },

    async getInitialAdministratorEmail(id) {
      const record = await client.organization.findUnique({
        where: { id },
        select: { initialAdminEmail: true },
      });
      return record?.initialAdminEmail ?? null;
    },

    async getProvisioningStatus(id) {
      const record = await client.organization.findUnique({
        where: { id },
        select: { provisioningStatus: true },
      });
      if (!record) throw new Error('Organization not found');
      return record.provisioningStatus as OrganizationProvisioningStatus;
    },

    async markProvisioningFailed(id, audit) {
      await client.$transaction(async (transaction) => {
        await transaction.organization.update({
          where: { id },
          data: { status: 'SUSPENDED', provisioningStatus: 'FAILED' },
        });
        await enqueueOrganizationAuditEvent(transaction, {
          organizationId: id,
          actorId: audit.actorId,
          resourceId: id,
          eventType: 'OrganizationProvisioningFailed',
          metadata: { organizationId: id },
          requestId: audit.requestId,
          traceId: audit.traceId,
        });
      });
    },

    async completeProvisioning(id, audit) {
      return client.$transaction(async (transaction) => {
        const record = await transaction.organization.update({
          where: { id },
          data: { status: 'ACTIVE', provisioningStatus: 'COMPLETE', initialAdminEmail: null },
        });
        await enqueueOrganizationAuditEvent(transaction, {
          organizationId: id,
          actorId: audit.actorId,
          resourceId: id,
          eventType: 'OrganizationStatusChanged',
          metadata: {
            organizationId: id,
            previousStatus: 'SUSPENDED',
            newStatus: 'ACTIVE',
          },
          requestId: audit.requestId,
          traceId: audit.traceId,
        });
        return toOrganization(record);
      });
    },

    async upsertMembership(input) {
      return client.$transaction(async (transaction) => {
        const record = await transaction.organizationMembership.upsert({
          where: {
            principalUserId_organizationId: {
              principalUserId: input.principalUserId,
              organizationId: input.organizationId,
            },
          },
          create: {
            principalUserId: input.principalUserId,
            organizationId: input.organizationId,
            profileUserId: input.profileUserId,
            revokedAt: null,
          },
          update: { profileUserId: input.profileUserId, grantedAt: new Date(), revokedAt: null },
        });
        await enqueueOrganizationAuditEvent(transaction, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          resourceId: input.organizationId,
          eventType: 'OrganizationMembershipGranted',
          metadata: {
            organizationId: input.organizationId,
            principalUserId: input.principalUserId,
            profileUserId: input.profileUserId,
          },
          requestId: input.requestId,
          traceId: input.traceId,
        });
        return {
          principalUserId: record.principalUserId,
          organizationId: record.organizationId,
          profileUserId: record.profileUserId,
          grantedAt: record.grantedAt,
        };
      });
    },

    async revokeMembership({ principalUserId, organizationId, actorId, requestId, traceId }) {
      return client.$transaction(async (transaction) => {
        const result = await transaction.organizationMembership.updateMany({
          where: { principalUserId, organizationId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (result.count > 0) {
          await enqueueOrganizationAuditEvent(transaction, {
            organizationId,
            actorId,
            resourceId: organizationId,
            eventType: 'OrganizationMembershipRevoked',
            metadata: { organizationId, principalUserId },
            requestId,
            traceId,
          });
        }
        return result.count > 0;
      });
    },

    async findMembership(principalUserId, organizationId) {
      const record = await client.organizationMembership.findUnique({
        where: { principalUserId_organizationId: { principalUserId, organizationId } },
        include: { organization: true },
      });
      if (!record || record.revokedAt) return null;
      return { profileUserId: record.profileUserId, organization: toOrganization(record.organization) };
    },

    async listMemberships(principalUserId) {
      const records = await client.organizationMembership.findMany({
        where: { principalUserId, revokedAt: null },
        include: { organization: true },
        orderBy: [{ grantedAt: 'asc' }, { organizationId: 'asc' }],
      });
      return records.map((record) => ({
        principalUserId: record.principalUserId,
        organizationId: record.organizationId,
        profileUserId: record.profileUserId,
        grantedAt: record.grantedAt,
        organization: toOrganization(record.organization),
      }));
    },

    async list(input) {
      const where = {
        ...(input.name ? { name: { contains: input.name } } : {}),
        ...(input.slug ? { slug: { contains: input.slug } } : {}),
        ...(input.status ? { status: input.status } : {}),
      };
      const skip = input.page * input.size;
      const [records, total] = await Promise.all([
        client.organization.findMany({
          where,
          skip,
          take: input.size,
          orderBy: toOrderBy(input.sort),
        }),
        client.organization.count({ where }),
      ]);

      return {
        items: records.map(toOrganization),
        total,
        page: input.page,
        size: input.size,
      };
    },
  };
}
