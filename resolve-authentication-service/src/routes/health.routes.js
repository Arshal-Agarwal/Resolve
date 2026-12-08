const { Router } = require('express');
const { pingRedis } = require('../redis/client');

const router = Router();

const liveness = (req, res) => {
  res.status(200).json({ status: 'ok', service: 'auth-service' });
};
router.get('/health/live', liveness);
router.get('/health', liveness);

// Readiness — checks the one dependency this service directly owns (Redis).
router.get('/health/ready', async (req, res) => {
  const redisOk = await pingRedis();
  const status = redisOk ? 'ready' : 'not_ready';
  res.status(redisOk ? 200 : 503).json({
    status,
    service: 'auth-service',
    checks: { redis: redisOk ? 'up' : 'down' },
  });
});

module.exports = router;
