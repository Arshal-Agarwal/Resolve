import express, { type Express } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import type { AppConfig } from './config/env.js';
import {
  createHealthRouter,
  type HealthDependencies,
} from './modules/organization/health.routes.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { errorHandler } from './shared/errors.js';
import { createLogger } from './shared/logger.js';
import { prisma } from './infrastructure/database/prisma.js';
import {
  createOrganizationRepository,
  type OrganizationRepository,
} from './modules/organization/organization.repository.js';
import { createOrganizationRouter } from './modules/organization/organization.routes.js';
import { createInternalOrganizationRouter } from './modules/organization/internal.routes.js';
import type { JwtVerifier } from './security/jwt.js';
import type { AuthorizationService, InternalAuthService } from './security/auth.types.js';
import {
  createMemoryIdempotencyStore,
  type IdempotencyStore,
} from './infrastructure/redis/idempotency.js';
import { AppError } from './shared/errors.js';
import { securityHeaders } from './middleware/security-headers.js';
import type { OrganizationServiceIntegrations } from './modules/organization/organization.service.js';
import type { TenantAccessStore } from './infrastructure/redis/tenant-access.js';

const openApiDocument = readFileSync(path.resolve(process.cwd(), 'docs/openapi.yaml'), 'utf8');

export interface AppDependencies extends HealthDependencies {
  organizationRepository?: OrganizationRepository;
  jwtVerifier?: JwtVerifier;
  authorizationService?: AuthorizationService;
  internalAuthService?: InternalAuthService;
  idempotencyStore?: IdempotencyStore;
  organizationIntegrations?: OrganizationServiceIntegrations;
  tenantAccess?: TenantAccessStore;
}

const unavailableJwtVerifier: JwtVerifier = {
  async verify() {
    throw new AppError(401, 'AUTH_INVALID_TOKEN', 'Authentication is not configured');
  },
};

const unavailableAuthorizationService: AuthorizationService = {
  async hasPermission() {
    return false;
  },
};

const unavailableInternalAuthService: InternalAuthService = {
  async authenticate() {
    throw new AppError(401, 'INTERNAL_AUTH_INVALID', 'Internal authentication is not configured');
  },
};

export function createApp(config: AppConfig, dependencies: AppDependencies): Express {
  const app = express();
  const logger = createLogger(config);
  const repository = dependencies.organizationRepository ?? createOrganizationRepository(prisma);
  const jwtVerifier = dependencies.jwtVerifier ?? unavailableJwtVerifier;
  const authorization = dependencies.authorizationService ?? unavailableAuthorizationService;
  const internalAuth = dependencies.internalAuthService ?? unavailableInternalAuthService;
  if (!dependencies.organizationIntegrations && config.NODE_ENV === 'production') {
    throw new Error('Organization provisioning integrations are required in production');
  }
  const organizationIntegrations = dependencies.organizationIntegrations ?? {
    provisioner: {
      async provisionInitialAdmin() {
        throw new AppError(503, 'ORG_ADMIN_PROVISIONING_FAILED', 'Organization provisioning is not configured');
      },
    },
    identities: {
      async getUser() {
        throw new AppError(503, 'ORG_DEPENDENCY_UNAVAILABLE', 'User & Team Service is not configured');
      },
    },
    tenantAccess: dependencies.tenantAccess ?? {
      async isOrganizationSuspended() { return false; },
      async isMembershipRevoked() { return false; },
      async markOrganizationSuspended() {},
      async clearOrganizationSuspended() {},
      async markMembershipRevoked() {},
      async clearMembershipRevoked() {},
    },
  };
  if (!dependencies.idempotencyStore && config.NODE_ENV !== 'test') {
    throw new Error('Idempotency storage is required outside test environments');
  }
  const idempotency = dependencies.idempotencyStore ?? createMemoryIdempotencyStore();

  app.disable('x-powered-by');
  app.use(securityHeaders(config.NODE_ENV));
  const allowedOrigins = new Set(
    (process.env.WEB_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  app.use((request, response, next) => {
    const origin = request.get('origin');
    if (origin && allowedOrigins.has(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Idempotency-Key, X-Idempotency-Key, X-Request-Id, X-Resolve-Client',
      );
      response.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      );
    }
    if (request.method === 'OPTIONS') {
      return response.sendStatus(origin && allowedOrigins.has(origin) ? 204 : 403);
    }
    return next();
  });
  app.use(requestIdMiddleware);
  app.use(
    pinoHttp({
      logger,
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers.x-internal-signature',
      ],
      genReqId: (_request, response) => response.locals.requestId as string,
      customProps: (_request, response) => ({
        requestId: response.locals.requestId,
        traceId: response.locals.traceId,
      }),
    }),
  );
  app.use(express.json());
  app.get('/docs/openapi.yaml', (_request, response) => {
    response.type('yaml').send(openApiDocument);
  });
  app.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: 'Resolve Organization Service API',
      swaggerOptions: { url: '/docs/openapi.yaml' },
    }),
  );
  app.use(createHealthRouter(config, dependencies));
  app.use(
    '/api/v1/organizations',
    createOrganizationRouter(
      repository,
      jwtVerifier,
      authorization,
      idempotency,
      organizationIntegrations,
    ),
  );
  app.use('/internal/v1/organizations', createInternalOrganizationRouter(repository, internalAuth));
  app.use(errorHandler);

  return app;
}
