process.env.NODE_ENV = 'test';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.USER_TEAM_SERVICE_URL = process.env.USER_TEAM_SERVICE_URL || 'http://localhost:4100';
process.env.ORGANIZATION_SERVICE_URL = process.env.ORGANIZATION_SERVICE_URL || 'http://localhost:4200';
process.env.RBAC_SERVICE_URL = process.env.RBAC_SERVICE_URL || 'http://localhost:4300';
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'test-only-internal-service-token';
process.env.INTERNAL_JWT_SECRET =
  process.env.INTERNAL_JWT_SECRET || 'test-only-internal-jwt-secret-at-least-32-characters';
process.env.INTERNAL_JWT_ISSUER = process.env.INTERNAL_JWT_ISSUER || 'resolve-internal-services';
process.env.MFA_ENCRYPTION_KEY =
  process.env.MFA_ENCRYPTION_KEY || 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
