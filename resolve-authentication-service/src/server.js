const createApp = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const { closeRedisClient } = require('./redis/client');
const { loadOrGenerateKeys } = require('./keys/keyManager');

function validateProductionConfig() {
  if (config.env !== 'production') return;
  if (config.dependencies.useMocks) {
    throw new Error('Production cannot use mocked User & Team or Organization services');
  }
  if (!config.jwt.privateKeyPem || !config.jwt.publicKeyPem) {
    throw new Error('Production requires JWT_PRIVATE_KEY_PEM and JWT_PUBLIC_KEY_PEM from a secret manager');
  }
  if (!config.sessionCookie.secure) {
    throw new Error('Production requires secure refresh cookies');
  }
  if (!config.mfa.encryptionKey || Buffer.from(config.mfa.encryptionKey, 'base64').length !== 32) {
    throw new Error('Production MFA_ENCRYPTION_KEY must be 32 bytes encoded as base64');
  }
  if (config.dependencies.internalJwtSecret.length < 32) {
    throw new Error('Production INTERNAL_JWT_SECRET must be at least 32 characters');
  }
  if (
    !process.env.SMTP_HOST ||
    !config.email.user ||
    !config.email.password ||
    !(config.email.secure || config.email.requireTLS)
  ) {
    throw new Error('Production requires authenticated SMTP with TLS');
  }
  if (!['Strict', 'Lax', 'None'].includes(config.sessionCookie.sameSite)) {
    throw new Error('REFRESH_COOKIE_SAME_SITE must be Strict, Lax, or None');
  }
  if (config.sessionCookie.sameSite === 'None' && !config.sessionCookie.secure) {
    throw new Error('SameSite=None requires secure refresh cookies');
  }
  if (
    config.web.allowedOrigins.length === 0 ||
    config.web.allowedOrigins.some((origin) => !origin.startsWith('https://')) ||
    !config.web.baseUrl.startsWith('https://')
  ) {
    throw new Error('Production WEB_ORIGINS and WEB_BASE_URL must use HTTPS');
  }
}

const app = createApp();
let server;

async function start() {
  validateProductionConfig();
  await loadOrGenerateKeys();
  server = app.listen(config.port, () => {
    logger.info(
      `auth-service listening on port ${config.port} (env=${config.env}, mocks=${config.dependencies.useMocks})`,
    );
  });
}

function shutdown(signal) {
  logger.info(`${signal} received, shutting down gracefully`);
  if (!server) {
    void closeRedisClient().finally(() => process.exit(0));
    return;
  }
  server.close(async () => {
    logger.info('HTTP server closed');
    await closeRedisClient();
    process.exit(0);
  });
  // Force-exit if graceful shutdown hangs.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch((err) => {
  logger.fatal({ err }, 'Authentication Service failed to start');
  process.exitCode = 1;
});

module.exports = { app, start };
