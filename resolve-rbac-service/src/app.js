const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const pinoHttp = require('pino-http');
const swaggerUi = require('swagger-ui-express');

const logger = require('./utils/logger');
const openapiSpec = require('./docs/openapiSpec');
const requestContext = require('./middleware/requestContext');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const healthRoutes = require('./routes/health.routes');
const rbacRoutes = require('./routes/rbac.routes');
const authzRoutes = require('./routes/authz.routes');
const provisioningRoutes = require('./routes/provisioning.routes');
const assignmentTargetsRoutes = require('./routes/assignmentTargets.routes');

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  const allowedOrigins = (process.env.WEB_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Idempotency-Key', 'X-Request-Id', 'X-Resolve-Client'],
  }));
  app.use(compression());
  // requestContext must run BEFORE the body parser so parse errors still
  // carry a requestId/traceId (Contract §2).
  app.use(requestContext);
  app.use(express.json({ limit: '100kb' }));
  app.use(
    pinoHttp({
      logger,
      customProps: (req) => ({ requestId: req.requestId, traceId: req.traceId }),
      autoLogging: { ignore: (req) => req.url === '/health' },
    }),
  );

  app.use(healthRoutes);
  app.use('/api/v1/rbac', rbacRoutes);
  app.use('/internal/v1/authz', authzRoutes);
  app.use('/internal/v1/provisioning', provisioningRoutes);
  app.use('/internal/v1/assignment-targets', assignmentTargetsRoutes);
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiSpec));
  app.get('/docs.json', (req, res) => res.json(openapiSpec));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
