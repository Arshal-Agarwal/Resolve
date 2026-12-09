import { createRbacAuditAuthorizationService } from '../../src/modules/audit/audit.authorization.js';
import type { AuthContext } from '../../src/security/auth.types.js';

const auth: AuthContext = {
  userId: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
  tokenId: '00000000-0000-4000-8000-000000000003',
  accessToken: 'user-access-token',
};

describe('RBAC audit authorization', () => {
  it('checks AUDIT_READ for the authenticated user and tenant', async () => {
    const fetcher = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ allowed: true }),
    });
    const service = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local/',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher,
    });

    await expect(service.canReadAudit(auth)).resolves.toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      'http://rbac.local/internal/v1/authz/check',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Internal-Service-Token': 'internal-token-that-is-long-enough-for-tests',
        }),
        body: JSON.stringify({
          userId: auth.userId,
          organizationId: auth.tenantId,
          permission: 'AUDIT_READ',
        }),
      }),
    );
  });

  it('returns a denial from RBAC without granting access', async () => {
    const service = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher: jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ allowed: false }),
      }),
    });
    await expect(service.canReadAudit(auth)).resolves.toBe(false);
  });

  it('delegates case record authorization to Case Management with both user and internal credentials', async () => {
    const fetcher = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ allowed: true }),
    });
    const service = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local/',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher,
    });
    const caseId = '00000000-0000-4000-8000-000000000004';

    await expect(service.canReadCase(auth, caseId)).resolves.toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      'http://cases.local/internal/v1/cases/' + caseId + '/read-access',
      expect.objectContaining({
        method: 'GET',
        headers: {
          Authorization: 'Bearer user-access-token',
          'X-Internal-Service-Token': 'internal-token-that-is-long-enough-for-tests',
        },
      }),
    );
  });

  it('fails closed when Case Management denies or cannot verify case access', async () => {
    const denied = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher: jest.fn().mockResolvedValue({ ok: true, json: async () => ({ allowed: false }) }),
    });
    await expect(denied.canReadCase(auth, 'case-id')).resolves.toBe(false);

    const unavailable = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher: jest.fn().mockRejectedValue(new Error('offline')),
    });
    await expect(unavailable.canReadCase(auth, 'case-id')).rejects.toMatchObject({
      statusCode: 503,
      code: 'AUDIT_AUTHZ_UNAVAILABLE',
    });
  });

  it('fails closed when RBAC is unavailable or returns an invalid response', async () => {
    const unavailable = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher: jest.fn().mockRejectedValue(new Error('offline')),
    });
    await expect(unavailable.canReadAudit(auth)).rejects.toMatchObject({
      statusCode: 503,
      code: 'AUDIT_AUTHZ_UNAVAILABLE',
    });

    const invalid = createRbacAuditAuthorizationService({
      baseUrl: 'http://rbac.local',
      caseServiceUrl: 'http://cases.local',
      internalServiceToken: 'internal-token-that-is-long-enough-for-tests',
      timeoutMs: 1000,
      fetcher: jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ allowed: 'yes' }),
      }),
    });
    await expect(invalid.canReadAudit(auth)).rejects.toMatchObject({
      statusCode: 503,
      code: 'AUDIT_AUTHZ_UNAVAILABLE',
    });
  });
});
