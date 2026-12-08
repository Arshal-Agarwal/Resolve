require('dotenv').config();

const app = require('./app');
const { pool } = require('./db/pool');
const { runMigrations } = require('./db/migrate');

const PORT = Number(process.env.PORT) || 8080;

async function start() {
  const required = ['JWT_SECRET', 'INTERNAL_JWT_SECRET', 'ORGANIZATION_SERVICE_URL', 'ORGANIZATION_SERVICE_TOKEN'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (process.env.JWT_SECRET.length < 32 || process.env.INTERNAL_JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET and INTERNAL_JWT_SECRET must each be at least 32 characters');
  }
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be an integer from 1 to 65535');
  await runMigrations(pool);
  app.listen(PORT, () => {
    console.log(`User & Team Service listening on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server', err);
  process.exit(1);
});
