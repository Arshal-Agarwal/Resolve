import { AppError } from '../shared/errors.js';
import type { AuthContext, AuthorizationService } from './auth.types.js';

function isPermissionResponse(value: unknown): value is {
  userId: string;
  organizationId: string;
  permissions: string[];
} {
  if (typeof value !== 'object' || value === null) return false;
  const response = value as Record<string, unknown>;
  return (
    typeof response.userId === 'string' &&
    typeof response.organizationId === 'string' &&
    Array.isArray(response.permissions) &&
    response.permissions.every((permission) => typeof permission === 'string')
  );
}

export function createRbacAuthorizationService(options: {
  baseUrl: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}): AuthorizationService {
  const fetcher = options.fetcher ?? fetch;
  const baseUrl = options.baseUrl.replace(/\/$/, '');
  const timeoutMs = options.timeoutMs ?? 3000;

  return {
    async hasPermission(actor: AuthContext, permission: string): Promise<boolean> {
      if (!actor.accessToken) {
        throw new AppError(401, 'AUTH_MISSING_TOKEN', 'Authentication is required');
      }

      let response: Response;
      try {
        response = await fetcher(
          `${baseUrl}/api/v1/rbac/users/${encodeURIComponent(actor.userId)}/permissions`,
          {
            headers: { authorization: `Bearer ${actor.accessToken}`, accept: 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
      } catch {
        throw new AppError(
          503,
          'ORG_DEPENDENCY_UNAVAILABLE',
          'RBAC Service is temporarily unavailable',
        );
      }

      if (response.status === 401) {
        throw new AppError(401, 'AUTH_MISSING_TOKEN', 'Authentication token is invalid');
      }
      if (!response.ok) {
        throw new AppError(
          503,
          'ORG_DEPENDENCY_UNAVAILABLE',
          'RBAC Service is temporarily unavailable',
        );
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'RBAC Service returned an invalid response');
      }
      if (
        !isPermissionResponse(body) ||
        body.userId !== actor.userId ||
        body.organizationId !== actor.tenantId
      ) {
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'RBAC Service returned an invalid response');
      }
      return body.permissions.includes(permission);
    },
  };
}
