const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { errorHandler } = require('./middleware/errorHandler');
const usersRoutes = require('./users/users.routes');
const teamsRoutes = require('./teams/teams.routes');
const internalRoutes = require('./internal/internal.routes');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');
const cors = require('cors');
const { pool } = require('./db/pool');
const { checkRevocationStore } = require('./security/revocation');
const app = express();
const swaggerDocument = YAML.load(path.join(__dirname, '..', 'openapi.yaml'));
app.use(cors());
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  req.requestId = req.get('x-request-id') || `req_${crypto.randomBytes(6).toString('hex')}`;
  req.traceId = req.get('x-b3-traceid') || crypto.randomBytes(16).toString('hex');
  next();
});
const liveness = (req, res) => res.status(200).json({ status: 'ok', service: 'user-team-service' });
app.get('/health/live', liveness);
app.get('/health', liveness);
app.get('/health/ready', async (req, res) => {
  const checks = { database: 'up', redis: 'up' };
  try {
    await pool.query('SELECT 1');
  } catch {
    checks.database = 'down';
  }
  try {
    await checkRevocationStore();
  } catch {
    checks.redis = 'down';
  }
  const ready = Object.values(checks).every((status) => status === 'up');
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    service: 'user-team-service',
    checks,
  });
});
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/teams', teamsRoutes);
app.use('/internal/v1', internalRoutes);
app.use(errorHandler);
module.exports = app;