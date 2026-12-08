import { SignJWT } from 'jose';
import { AppError } from '../../shared/errors.js';
import type { AppConfig } from '../../config/env.js';

export interface OrganizationProvisioner {
  provisionInitialAdmin(input: {
    organizationId: string;
    email: string;
    requestId?: string;
    traceId?: string;
  }): Promise<{ profileUserId: string }>;
}

export interface OrganizationIdentityLookup {
  getUser(userId: string): Promise<{
    id: string;
    organizationId: string;
    email: string;
    status: string;
  } | null>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toInternalUser(value: unknown): {
  id: string;
  organizationId: string;
  email: string;
  status: string;
} {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.organizationId !== 'string' ||
    typeof value.email !== 'string' ||
    typeof value.status !== 'string'
  ) {
    throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'User & Team Service returned an invalid response');
  }
  return {
    id: value.id,
    organizationId: value.organizationId,
    email: value.email,
    status: value.status,
  };
}

export function createOrganizationIntegrations(
  config: AppConfig,
  fetcher: typeof fetch = fetch,
): {
  provisioner: OrganizationProvisioner;
  identities: OrganizationIdentityLookup;
} {
  const secret = config.INTERNAL_AUTH_SECRET;
  if (!secret) throw new Error('INTERNAL_AUTH_SECRET is required for internal service calls');
  const userTeamUrl = config.USER_TEAM_SERVICE_URL;
  const rbacUrl = config.RBAC_SERVICE_URL;
  const authenticationUrl = config.AUTHENTICATION_SERVICE_URL;
  if (!userTeamUrl || !rbacUrl || !authenticationUrl) {
    throw new Error('User & Team, RBAC, and Authentication service URLs are required');
  }
  const serviceName = 'organization-service';

  async function serviceToken(): Promise<string> {
    return new SignJWT({ service: serviceName, type: 'service' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(config.INTERNAL_JWT_ISSUER)
      .setIssuedAt()
      .setExpirationTime('60s')
      .sign(new TextEncoder().encode(secret));
  }

  async function postJson(baseUrl: string, path: string, body: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher(`${baseUrl.replace(/\/$/, '')}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await serviceToken()}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'A required identity service is unavailable');
    }
    if (!response.ok) {
      throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'A required identity service rejected provisioning');
    }
    try {
      return await response.json();
    } catch {
      throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'A required identity service returned an invalid response');
    }
  }

  const provisioner: OrganizationProvisioner = {
    async provisionInitialAdmin({ organizationId, email }) {
      const user = toInternalUser(
        await postJson(userTeamUrl, '/internal/v1/users/provision-initial-admin', {
          organizationId,
          email,
        }),
      );
      if (user.organizationId !== organizationId || user.status !== 'ACTIVE') {
        throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'Initial administrator profile is not active in the new organization');
      }

      await postJson(rbacUrl, '/internal/v1/provisioning/organization-admin', {
        userId: user.id,
        organizationId,
      });
      const invitation = await postJson(
        authenticationUrl,
        '/internal/v1/auth/invitations',
        { userId: user.id, organizationId },
      );
      if (!isRecord(invitation) || invitation.status !== 'accepted') {
        throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'Initial administrator invitation was not delivered');
      }
      return { profileUserId: user.id };
    },
  };

  const identities: OrganizationIdentityLookup = {
    async getUser(userId) {
      let response: Response;
      try {
        response = await fetcher(
          `${userTeamUrl.replace(/\/$/, '')}/internal/v1/users/${encodeURIComponent(userId)}`,
          {
            headers: {
              authorization: `Bearer ${await serviceToken()}`,
              accept: 'application/json',
            },
            signal: AbortSignal.timeout(3000),
          },
        );
      } catch {
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'User & Team Service is temporarily unavailable');
      }
      if (response.status === 404) return null;
      if (!response.ok) {
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'User & Team Service is temporarily unavailable');
      }
      try {
        return toInternalUser(await response.json());
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'User & Team Service returned an invalid response');
      }
    },
  };

  return { provisioner, identities };
}
