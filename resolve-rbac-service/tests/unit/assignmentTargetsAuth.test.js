process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://rbac:rbac@localhost:5432/rbac';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.AUTHENTICATION_SERVICE_URL = process.env.AUTHENTICATION_SERVICE_URL || 'http://localhost:4001';
process.env.INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN || 'test-internal-service-token-at-least-32';
process.env.INTERNAL_JWT_SECRET = process.env.INTERNAL_JWT_SECRET || 'test-internal-jwt-secret-at-least-32-chars';
process.env.INTERNAL_JWT_ISSUER = process.env.INTERNAL_JWT_ISSUER || 'resolve-internal-services';

const { SignJWT } = require('jose');
const caseAssignmentAuth = require('../../src/middleware/caseAssignmentAuth');

const secret = new TextEncoder().encode(process.env.INTERNAL_JWT_SECRET);

async function requestAs(service) {
  const token = await new SignJWT({ service, type: 'service' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(process.env.INTERNAL_JWT_ISSUER)
    .setExpirationTime('60s')
    .sign(secret);
  const req = { headers: { authorization: `Bearer ${token}` } };
  return new Promise((resolve) => {
    caseAssignmentAuth(req, {}, (error) => resolve(error));
  });
}

describe('assignment target internal service authentication', () => {
  test.each(['case-management-service', 'workflow-service'])(
    'accepts the %s service token',
    async (service) => {
      await expect(requestAs(service)).resolves.toBeUndefined();
    },
  );

  test('rejects unrelated service tokens', async () => {
    await expect(requestAs('document-service')).resolves.toMatchObject({
      code: 'AUTHZ_INVALID_TOKEN',
    });
  });
});
