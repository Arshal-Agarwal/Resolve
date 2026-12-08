import { Router, type Request, type Response } from 'express';
import type { AppConfig } from '../../config/env.js';

export interface HealthDependencies {
  checkDatabase: () => Promise<void>;
  checkRedis: () => Promise<void>;
  checkKafka?: () => Promise<void>;
}

export function createHealthRouter(config: AppConfig, dependencies: HealthDependencies): Router {
  const router = Router();

  const liveness = (_request: Request, response: Response) => {
    response.status(200).json({
      status: 'ok',
      service: config.SERVICE_NAME,
      timestamp: new Date().toISOString(),
      requestId: response.locals.requestId,
    });
  };
  router.get('/health/live', liveness);
  router.get('/health', liveness);

  router.get('/health/ready', async (_request, response) => {
    const [databaseCheck, redisCheck, kafkaCheck] = await Promise.allSettled([
      dependencies.checkDatabase(),
      dependencies.checkRedis(),
      ...(config.KAFKA_ENABLED ? [dependencies.checkKafka?.() ?? Promise.reject(new Error('Kafka check is not configured'))] : []),
    ]);
    const databaseReady = databaseCheck.status === 'fulfilled';
    const redisReady = redisCheck.status === 'fulfilled';
    const kafkaReady = !config.KAFKA_ENABLED || kafkaCheck?.status === 'fulfilled';
    const ready = databaseReady && redisReady && kafkaReady;

    response.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'not_ready',
      service: config.SERVICE_NAME,
      checks: {
        database: databaseReady ? 'up' : 'down',
        redis: redisReady ? 'up' : 'down',
        ...(config.KAFKA_ENABLED ? { kafka: kafkaReady ? 'up' : 'down' } : {}),
      },
      requestId: response.locals.requestId,
    });
  });

  return router;
}
