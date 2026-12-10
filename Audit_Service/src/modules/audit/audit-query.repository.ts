import type { Prisma, PrismaClient } from '@prisma/client';
import type { AuditPage, AuditQuery } from './audit-query.types.js';

const auditRecordSelect = {
  id: true,
  eventId: true,
  tenantId: true,
  actorId: true,
  action: true,
  eventVersion: true,
  resourceType: true,
  resourceId: true,
  caseId: true,
  details: true,
  timestamp: true,
  oldValue: true,
  newValue: true,
  requestId: true,
  traceId: true,
  createdAt: true,
} satisfies Prisma.AuditLogSelect;

export type AuditRecord = Prisma.AuditLogGetPayload<{
  select: typeof auditRecordSelect;
}>;

export interface AuditQueryRepository {
  findPage(
    tenantId: string,
    query: AuditQuery,
  ): Promise<AuditPage<AuditRecord>>;
}

export function createAuditQueryRepository(
  prisma: PrismaClient,
): AuditQueryRepository {
  return {
    async findPage(tenantId, query) {
      const searchIsUuid =
        query.search !== undefined &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          query.search,
        );
      const where: Prisma.AuditLogWhereInput = {
        tenantId,
        ...(query.id ? { id: query.id } : {}),
        ...(query.caseId ? { caseId: query.caseId } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        ...(query.actorId ? { actorId: query.actorId } : {}),
        ...(query.eventType ? { action: query.eventType } : {}),
        ...(query.resourceType ? { resourceType: query.resourceType } : {}),
        ...(query.details
          ? { details: { contains: query.details, mode: 'insensitive' } }
          : {}),
        ...(query.search
          ? {
              OR: [
                { action: { contains: query.search, mode: 'insensitive' } },
                { resourceType: { contains: query.search, mode: 'insensitive' } },
                { details: { contains: query.search, mode: 'insensitive' } },
                ...(searchIsUuid ? [{ resourceId: query.search }, { actorId: query.search }] : []),
              ],
            }
          : {}),
        ...(query.from || query.to
          ? {
              timestamp: {
                ...(query.from ? { gte: query.from } : {}),
                ...(query.to ? { lte: query.to } : {}),
              },
            }
          : {}),
      };
      const orderBy: Prisma.AuditLogOrderByWithRelationInput = {
        [query.sortBy]: query.sortDirection,
      };
      const skip = query.page * query.size;

      const [content, totalElements] = await prisma.$transaction([
        prisma.auditLog.findMany({
          where,
          select: auditRecordSelect,
          skip,
          take: query.size,
          orderBy: [orderBy, { id: 'asc' }],
        }),
        prisma.auditLog.count({ where }),
      ]);

      return {
        content,
        page: query.page,
        size: query.size,
        totalElements,
        totalPages: Math.ceil(totalElements / query.size),
      };
    },
  };
}
