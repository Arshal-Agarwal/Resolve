const createApp = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const { closePool } = require('./db/pool');
const { closeRedisClient } = require('./cache/client');
const { runOutboxRelay } = require('./audit/outboxRelay');
const auditProducer = require('./audit/producer');

if (config.env === 'production' && config.auth.useMockJwks) {
  throw new Error('Production cannot use the mock Authentication JWKS service');
}

const app = createApp();

if (config.audit.kafkaBrokers.length === 0) {
  throw new Error('KAFKA_BOOTSTRAP_SERVERS is required for RBAC audit events');
}

const relayTimer = setInterval(() => {
  runOutboxRelay().catch((err) => logger.error({ err }, 'RBAC audit outbox relay failed'));
}, config.audit.outboxPollIntervalMs);
relayTimer.unref();

const server = app.listen(config.port, () => {
  logger.info(`rbac-service listening on port ${config.port} (env=${config.env})`);
});

function shutdown(signal) {
  logger.info(`${signal} received, shutting down gracefully`);
  clearInterval(relayTimer);
  server.close(async () => {
    logger.info('HTTP server closed');
    try {
      await auditProducer.disconnect();
    } catch (err) {
      logger.error({ err }, 'Failed to disconnect RBAC Kafka producer');
    }
    await closePool();
    await closeRedisClient();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = server;
