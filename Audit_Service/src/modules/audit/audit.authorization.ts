import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import type { AuditAuthorizationService } from '../../security/auth.types.js';

const permissionResponseSchema = z.object({ allowed: z.boolean() }).strict();

export function createRbacAuditAuthorizationService(options: {
  baseUrl: string;
  caseServiceUrl: string;
  internalServiceToken?: string;
  timeoutMs: number;
  fetcher?: typeof fetch;
}): AuditAuthorizationService {
  const fetcher = options.fetcher ?? fetch;

  return {
    async canReadAudit(auth) {
      if (!options.internalServiceToken) {
        throw new AppError(
          503,
          'AUDIT_AUTHZ_UNAVAILABLE',
          'Audit authorization is not configured',
        );
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const response = await fetcher(
          `${options.baseUrl.replace(/\/$/, '')}/internal/v1/authz/check`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Service-Token': options.internalServiceToken,
            },
            body: JSON.stringify({
              userId: auth.userId,
              organizationId: auth.tenantId,
              permission: 'AUDIT_READ',
            }),
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          throw new AppError(
            503,
            'AUDIT_AUTHZ_UNAVAILABLE',
            'Audit authorization is temporarily unavailable',
          );
        }

        const result = permissionResponseSchema.safeParse(await response.json());
        if (!result.success) {
          throw new AppError(
            503,
            'AUDIT_AUTHZ_UNAVAILABLE',
            'RBAC Service returned an invalid authorization response',
          );
        }
        return result.data.allowed;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          503,
          'AUDIT_AUTHZ_UNAVAILABLE',
          'Audit authorization is temporarily unavailable',
        );
      } finally {
        clearTimeout(timeout);
      }
    },
    async canReadCase(auth, caseId) {
      if (!options.internalServiceToken || !auth.accessToken) {
        throw new AppError(503, 'AUDIT_AUTHZ_UNAVAILABLE', 'Case record authorization is not configured');
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
      try {
        const response = await fetcher(
          options.caseServiceUrl.replace(/\/$/, '') + '/internal/v1/cases/' + encodeURIComponent(caseId) + '/read-access',
          {
            method: 'GET',
            headers: {
              Authorization: 'Bearer ' + auth.accessToken,
              'X-Internal-Service-Token': options.internalServiceToken,
            },
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          throw new AppError(503, 'AUDIT_AUTHZ_UNAVAILABLE', 'Case record authorization is temporarily unavailable');
        }
        const result = permissionResponseSchema.safeParse(await response.json());
        if (!result.success) {
          throw new AppError(503, 'AUDIT_AUTHZ_UNAVAILABLE', 'Case Management returned an invalid authorization response');
        }
        return result.data.allowed;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(503, 'AUDIT_AUTHZ_UNAVAILABLE', 'Case record authorization is temporarily unavailable');
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
