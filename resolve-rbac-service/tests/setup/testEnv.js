process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@localhost:5432/resolve_test';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.AUTHENTICATION_SERVICE_URL =
  process.env.AUTHENTICATION_SERVICE_URL || 'http://localhost:4400';
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'test-only-internal-service-token';
process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || 'test-only-internal-jwt-secret-at-least-32-characters';
process.env.USE_MOCK_JWKS = process.env.USE_MOCK_JWKS || 'true';
