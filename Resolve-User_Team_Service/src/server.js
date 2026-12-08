require('dotenv').config();

const app = require('./app');
const { pool } = require('./db/pool');
const { runMigrations } = require('./db/migrate');
const { runOutboxRelay } = require('./audit/outboxRelay');
const auditProducer = require('./audit/producer');

const PORT = Number(process.env.PORT) || 8080;

async function start() {
  const required = [
    'INTERNAL_JWT_SECRET',
    'ORGANIZATION_SERVICE_URL',
    'ORGANIZATION_SERVICE_TOKEN',
    'RBAC_SERVICE_URL',
    'KAFKA_BOOTSTRAP_SERVERS',
    'REDIS_URL',
  ];
  const missing = required.filter((name) => !process.env[name]);
  if (!process.env.JWT_JWKS_URL && !process.env.JWT_SECRET) missing.push('JWT_JWKS_URL or JWT_SECRET');
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }
  if (process.env.INTERNAL_JWT_SECRET.length < 32) {
    throw new Error('INTERNAL_JWT_SECRET must be at least 32 characters');
  }
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_JWKS_URL) {
    throw new Error('Production requires JWT_JWKS_URL for RS256 access-token verification');
  }
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be an integer from 1 to 65535');
  await runMigrations(pool);
  const relayTimer = setInterval(() => {
    runOutboxRelay().catch((err) => console.error('User & Team audit outbox relay failed', err));
  }, Number(process.env.OUTBOX_POLL_INTERVAL_MS) || 5000);
  relayTimer.unref();
  const server = app.listen(PORT, () => {
    console.log(`User & Team Service listening on port ${PORT}`);
  });

  async function shutdown(signal) {
    console.log(`${signal} received, shutting down User & Team Service`);
    clearInterval(relayTimer);
    server.close(async () => {
      try {
        await auditProducer.disconnect();
      } catch (error) {
        console.error('Failed to disconnect User & Team Kafka producer', error);
      }
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Failed to start server', err);
  process.exit(1);
});
