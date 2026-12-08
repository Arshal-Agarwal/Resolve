import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import {
  prisma,
  disconnectDatabase,
  checkDatabaseHealth,
} from './infrastructure/database/prisma.js';
import { createRedisClient, checkRedisHealth } from './infrastructure/redis/client.js';
import { createRedisRevocationChecker } from './infrastructure/redis/revocation.js';
import { createLogger } from './shared/logger.js';
import { createJwtVerifier, createJwksJwtVerifier } from './security/jwt.js';
import { createRbacAuthorizationService } from './security/authorization.js';
import {
  createHmacInternalAuthService,
  createServiceJwtInternalAuthService,
} from './security/internal-auth.js';
import { createRedisIdempotencyStore } from './infrastructure/redis/idempotency.js';
import { createOrganizationIntegrations } from './modules/organization/organization.integrations.js';
import { createTenantAccessStore } from './infrastructure/redis/tenant-access.js';
import { Kafka } from 'kafkajs';
import { createAuditOutboxRelay } from './infrastructure/kafka/audit-outbox.js';

const config = loadConfig();
const logger = createLogger(config);

// Canonical JWT verification (Authentication contract §7): access tokens are
// RS256 signed by the Authentication Service and verified against its JWKS.
// HS256 with a shared secret is the local development fallback and is refused
// in production so a non-canonical mechanism cannot silently handle authN.
if (config.NODE_ENV === 'production' && config.JWT_ALGORITHM !== 'rs256') {
  throw new Error(
    'Production requires JWT_ALGORITHM=rs256 (canonical RS256/JWKS verification); ' +
      'HS256 is a local development fallback.',
  );
}
if (config.JWT_ALGORITHM === 'rs256' && !config.JWT_JWKS_URL) {
  throw new Error('JWT_JWKS_URL is required when JWT_ALGORITHM=rs256');
}
if (config.JWT_ALGORITHM === 'hs256' && !config.JWT_SECRET) {
  throw new Error('JWT_SECRET is required when JWT_ALGORITHM=hs256');
}

// Canonical internal service authentication: mTLS client cert or a signed
// service-to-service JWT carrying a `service` claim. The local HMAC scheme is
// a development fallback and is refused in production.
if (config.NODE_ENV === 'production' && config.INTERNAL_AUTH_MODE !== 'service-jwt') {
  throw new Error(
    'Production requires INTERNAL_AUTH_MODE=service-jwt (canonical service-to-service JWT); ' +
      'the HMAC scheme is a local development fallback.',
  );
}
if (config.NODE_ENV === 'production' && !config.KAFKA_ENABLED) {
  throw new Error('Production requires KAFKA_ENABLED=true so organization audit events are delivered');
}
if (
  config.INTERNAL_AUTH_MODE === 'service-jwt' &&
  !config.INTERNAL_JWT_JWKS_URL &&
  !config.INTERNAL_AUTH_SECRET
) {
  throw new Error(
    'INTERNAL_JWT_JWKS_URL (or INTERNAL_AUTH_SECRET) is required when INTERNAL_AUTH_MODE=service-jwt',
  );
}
if (config.INTERNAL_AUTH_MODE === 'hmac' && !config.INTERNAL_AUTH_SECRET) {
  throw new Error('INTERNAL_AUTH_SECRET is required when INTERNAL_AUTH_MODE=hmac');
}

const serviceUrls = [
  config.USER_TEAM_SERVICE_URL,
  config.AUTHENTICATION_SERVICE_URL,
  config.RBAC_SERVICE_URL,
];
const hasServiceUrls = serviceUrls.every((value) => Boolean(value));
if (config.NODE_ENV === 'production' && !hasServiceUrls) {
  throw new Error('User & Team, Authentication, and RBAC service URLs are required in production');
}
if (config.NODE_ENV === 'production' && !config.INTERNAL_AUTH_SECRET) {
  throw new Error('INTERNAL_AUTH_SECRET is required for service authentication');
}
const rbacServiceUrl = config.RBAC_SERVICE_URL;
if (config.KAFKA_ENABLED && config.KAFKA_BOOTSTRAP_SERVERS.length === 0) {
  throw new Error('KAFKA_BOOTSTRAP_SERVERS is required when KAFKA_ENABLED=true');
}

const redis = createRedisClient(config);
const revocationChecker = createRedisRevocationChecker(redis);
const tenantAccess = createTenantAccessStore(redis);
const auditOutboxRelay = config.KAFKA_ENABLED
  ? createAuditOutboxRelay(
      prisma,
      new Kafka({
        clientId: config.KAFKA_CLIENT_ID,
        brokers: config.KAFKA_BOOTSTRAP_SERVERS,
      }).producer(),
      logger,
      config.OUTBOX_POLL_INTERVAL_MS,
    )
  : undefined;
auditOutboxRelay?.start();

const jwtVerifier =
  config.JWT_ALGORITHM === 'rs256'
    ? createJwksJwtVerifier({
        jwksUrl: config.JWT_JWKS_URL as string,
        issuer: config.JWT_ISSUER,
        ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
        revocationChecker,
      })
    : createJwtVerifier({
        secret: config.JWT_SECRET as string,
        issuer: config.JWT_ISSUER,
        ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
        revocationChecker,
      });

const internalAuthService =
  config.INTERNAL_AUTH_MODE === 'service-jwt'
    ? createServiceJwtInternalAuthService({
        issuer: config.INTERNAL_JWT_ISSUER,
        allowedServices: config.INTERNAL_ALLOWED_SERVICES,
        ...(config.INTERNAL_JWT_JWKS_URL
          ? { jwksUrl: config.INTERNAL_JWT_JWKS_URL as string }
          : { secret: config.INTERNAL_AUTH_SECRET as string }),
      })
    : createHmacInternalAuthService({
        secret: config.INTERNAL_AUTH_SECRET as string,
        allowedServices: config.INTERNAL_ALLOWED_SERVICES,
      });

const app = createApp(config, {
  checkDatabase: () => checkDatabaseHealth(prisma),
  checkRedis: () => checkRedisHealth(redis),
  ...(auditOutboxRelay ? { checkKafka: () => auditOutboxRelay.checkReady() } : {}),
  jwtVerifier,
  ...(rbacServiceUrl
    ? { authorizationService: createRbacAuthorizationService({ baseUrl: rbacServiceUrl }) }
    : {}),
  internalAuthService,
  idempotencyStore: createRedisIdempotencyStore(redis),
  tenantAccess,
  ...(hasServiceUrls
    ? {
        organizationIntegrations: {
          ...createOrganizationIntegrations(config),
          tenantAccess,
        },
      }
    : {}),
});

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'HTTP server listening');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await auditOutboxRelay?.stop();
    await redis.quit();
    await disconnectDatabase();
    process.exit(0);
  });
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
