const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

describe('Phase 2 integration: login, refresh, logout (Contract §5-7)', () => {
  let tmpDir;
  let app;
  let userTeamServer;
  let organizationServer;
  let rbacServer;
  let FIXTURE_USER;
  let FIXTURE_ORG;
  let FIXTURE_OTHER_ORG;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-keys-'));
    const config = require('../../src/config');
    config.jwt.privateKeyPath = path.join(tmpDir, 'private.pem');
    config.jwt.publicKeyPath = path.join(tmpDir, 'public.pem');

    const mocks = require('../../mocks/server');
    FIXTURE_USER = mocks.FIXTURE_USER;
    FIXTURE_ORG = mocks.FIXTURE_ORG;
    FIXTURE_OTHER_ORG = mocks.FIXTURE_OTHER_ORG;

    // Real HTTP servers, not mocked axios — this proves the actual client
    // code + contract shapes agree, not just that we asserted the right
    // function got called.
    userTeamServer = await new Promise((resolve) => {
      const s = mocks.buildUserTeamMock().listen(0, () => resolve(s));
    });
    organizationServer = await new Promise((resolve) => {
      const s = mocks.buildOrganizationMock().listen(0, () => resolve(s));
    });
    rbacServer = await new Promise((resolve) => {
      const s = mocks.buildRbacMock().listen(0, () => resolve(s));
    });

    config.dependencies.userTeamServiceUrl = `http://127.0.0.1:${userTeamServer.address().port}`;
    config.dependencies.organizationServiceUrl = `http://127.0.0.1:${organizationServer.address().port}`;
    config.dependencies.rbacServiceUrl = `http://127.0.0.1:${rbacServer.address().port}`;

    const createApp = require('../../src/app');
    app = createApp();
  });

  afterAll(async () => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    if (userTeamServer) await new Promise((resolve) => userTeamServer.close(resolve));
    if (organizationServer) await new Promise((resolve) => organizationServer.close(resolve));
    if (rbacServer) await new Promise((resolve) => rbacServer.close(resolve));
  });

  describe('POST /api/v1/auth/login', () => {
    it('issues a token pair for correct credentials', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('accessToken');
      expect(res.body).toHaveProperty('refreshToken');
      expect(res.body.tokenType).toBe('Bearer');
    });

    it('returns generic AUTH_INVALID_CREDENTIALS for a wrong password (anti-enumeration)', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: 'totally-wrong',
        organizationSlug: FIXTURE_ORG.slug,
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('returns the SAME error code for an unknown organization slug (anti-enumeration)', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: 'no-such-org',
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('returns the SAME error code for an unknown email (anti-enumeration)', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'nobody@acmebank.com',
        password: 'whatever',
        organizationSlug: FIXTURE_ORG.slug,
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('rejects correct credentials for inactive users', async () => {
      const originalStatus = FIXTURE_USER.status;
      FIXTURE_USER.status = 'INACTIVE';
      try {
        const res = await request(app).post('/api/v1/auth/login').send({
          email: FIXTURE_USER.email,
          password: FIXTURE_USER.plaintextPassword,
          organizationSlug: FIXTURE_ORG.slug,
        });
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');
      } finally {
        FIXTURE_USER.status = originalStatus;
      }
    });

    it('rejects a malformed request body with AUTH_VALIDATION_ERROR', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('AUTH_VALIDATION_ERROR');
    });

    it('rate-limits after repeated failed attempts from the same email+ip', async () => {
      const attempt = () =>
        request(app).post('/api/v1/auth/login').send({
          email: 'ratelimit-target@acmebank.com',
          password: 'wrong',
          organizationSlug: FIXTURE_ORG.slug,
        });

      let lastRes;
      for (let i = 0; i < 11; i += 1) {
        lastRes = await attempt();
      }
      expect(lastRes.status).toBe(429);
      expect(lastRes.body.error.code).toBe('AUTH_RATE_LIMITED');
    });
  });

  describe('GET /api/v1/auth/session', () => {
    beforeEach(async () => {
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().flushall();
    });

    it('returns the active identity and RBAC effective permission codes', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });

      const session = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`);

      expect(session.status).toBe(200);
      expect(session.body.user).toMatchObject({
        id: FIXTURE_USER.id,
        organizationId: FIXTURE_ORG.id,
        email: FIXTURE_USER.email,
        fullName: 'Jane Doe',
        permissions: ['CASE_READ'],
      });
      expect(session.body.organizations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: FIXTURE_ORG.id, status: 'ACTIVE' }),
        ]),
      );
      expect(session.body.expiresAt).toEqual(expect.any(String));
    });

    it('rejects a session for an inactive organization', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      const originalStatus = FIXTURE_ORG.status;
      FIXTURE_ORG.status = 'SUSPENDED';
      try {
        const session = await request(app)
          .get('/api/v1/auth/session')
          .set('Authorization', `Bearer ${loginRes.body.accessToken}`);
        expect(session.status).toBe(403);
        expect(session.body.error.code).toBe('AUTH_ACCOUNT_DISABLED');
      } finally {
        FIXTURE_ORG.status = originalStatus;
      }
    });

    it('rejects a token after the organization membership is revoked', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().set(
        `organization:membership-revoked:${FIXTURE_USER.id}:${FIXTURE_ORG.id}`,
        '1',
        'EX',
        60,
      );

      const session = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`);

      expect(session.status).toBe(403);
      expect(session.body.error.code).toBe('ORG_MEMBERSHIP_REVOKED');
    });
  });

  describe('POST /api/v1/auth/organizations/switch', () => {
    beforeEach(async () => {
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().flushall();
    });

    it('issues a target-tenant token only for an explicit active membership', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });

      const switched = await request(app)
        .post('/api/v1/auth/organizations/switch')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .send({ organizationId: FIXTURE_OTHER_ORG.id });

      expect(switched.status).toBe(200);
      const { decodeJwt } = require('jose');
      expect(decodeJwt(switched.body.accessToken)).toMatchObject({
        sub: '8e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f',
        tenantId: FIXTURE_OTHER_ORG.id,
        principalId: FIXTURE_USER.id,
      });
      const session = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', `Bearer ${switched.body.accessToken}`);
      expect(session.status).toBe(200);
      expect(session.body.user.organizationId).toBe(FIXTURE_OTHER_ORG.id);
    });

    it('rejects a tenant without an explicit membership', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });

      const switched = await request(app)
        .post('/api/v1/auth/organizations/switch')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .send({ organizationId: '5fa85f64-5717-4562-b3fc-2c963f66afa6' });

      expect(switched.status).toBe(403);
      expect(switched.body.error.code).toBe('AUTH_ORGANIZATION_FORBIDDEN');
    });
  });

  describe('POST /api/v1/auth/invitations/accept', () => {
    beforeEach(async () => {
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().flushall();
    });

    it('sets the password and consumes a valid invitation exactly once', async () => {
      const { getRedisClient } = require('../../src/redis/client');
      const redisKeys = require('../../src/redis/keys');
      const redis = getRedisClient();
      const invitationToken = 'test-invitation-token';
      const invitation = {
        userId: FIXTURE_USER.id,
        organizationId: FIXTURE_ORG.id,
        email: FIXTURE_USER.email,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
      await redis.set(redisKeys.invitationToken(invitationToken), JSON.stringify(invitation), 'EX', 60);
      await redis.set(redisKeys.invitationForUser(FIXTURE_USER.id), invitationToken, 'EX', 60);

      const accepted = await request(app)
        .post('/api/v1/auth/invitations/accept')
        .send({ invitationToken, newPassword: 'SecurePassword!2026' });
      expect(accepted.status).toBe(200);
      expect(accepted.body).toHaveProperty('accessToken');
      expect(accepted.body).toHaveProperty('refreshToken');

      const reused = await request(app)
        .post('/api/v1/auth/invitations/accept')
        .send({ invitationToken, newPassword: 'AnotherPassword!2026' });
      expect(reused.status).toBe(400);
      expect(reused.body.error.code).toBe('AUTH_INVITATION_INVALID');
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    beforeEach(async () => {
      // The rate-limit test above deliberately exhausts the IP counter for
      // this test client — flush it so it doesn't leak into unrelated tests.
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().flushall();
    });

    it('rotates a valid refresh token for a new pair, and invalidates the old one', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      const { refreshToken } = loginRes.body;

      const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.refreshToken).not.toBe(refreshToken);

      const reuseRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
      expect(reuseRes.status).toBe(401);
      expect(reuseRes.body.error.code).toBe('AUTH_INVALID_REFRESH_TOKEN');
    });

    it('revokes the rotated session family when an old refresh token is replayed', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      const rotated = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken });
      expect(rotated.status).toBe(200);

      const replay = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken });
      expect(replay.status).toBe(401);

      const revokedFamily = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: rotated.body.refreshToken });
      expect(revokedFamily.status).toBe(401);
    });

    it('stores browser refresh credentials only in an HTTP-only cookie', async () => {
      const browser = request.agent(app);
      const loginRes = await browser
        .post('/api/v1/auth/login')
        .set('Origin', 'http://localhost:5173')
        .set('X-Resolve-Client', 'web')
        .send({
          email: FIXTURE_USER.email,
          password: FIXTURE_USER.plaintextPassword,
          organizationSlug: FIXTURE_ORG.slug,
        });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.refreshToken).toBeUndefined();
      expect(loginRes.headers['set-cookie'][0]).toMatch(/HttpOnly/i);

      const refreshRes = await browser
        .post('/api/v1/auth/refresh')
        .set('Origin', 'http://localhost:5173')
        .set('X-Resolve-Client', 'web')
        .send({});
      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.refreshToken).toBeUndefined();
      expect(refreshRes.headers['set-cookie'][0]).toMatch(/HttpOnly/i);

      const logoutRes = await browser
        .post('/api/v1/auth/logout')
        .set('Origin', 'http://localhost:5173')
        .set('X-Resolve-Client', 'web')
        .set('Authorization', `Bearer ${refreshRes.body.accessToken}`)
        .send({});
      expect(logoutRes.status).toBe(204);
      expect(logoutRes.headers['set-cookie'][0]).toMatch(/Max-Age=0/i);
    });

    it('rejects an unknown refresh token', async () => {
      const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'not-a-real-token' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_REFRESH_TOKEN');
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    beforeEach(async () => {
      const { getRedisClient } = require('../../src/redis/client');
      await getRedisClient().flushall();
    });

    it('requires a valid access token', async () => {
      const res = await request(app).post('/api/v1/auth/logout');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_TOKEN');
    });

    it('revokes the access token so it cannot be used again', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });

      const { accessToken } = loginRes.body;

      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(logoutRes.status).toBe(204);

      const secondLogoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(secondLogoutRes.status).toBe(401);
      expect(secondLogoutRes.body.error.code).toBe('AUTH_INVALID_TOKEN');
    });

    it('rejects expired access tokens', async () => {
      const { SignJWT } = require('jose');
      const config = require('../../src/config');
      const { getSigningKey } = require('../../src/keys/keyManager');
      const expiredToken = await new SignJWT({
        sub: FIXTURE_USER.id,
        tenantId: FIXTURE_ORG.id,
        email: FIXTURE_USER.email,
        tokenId: '4c4a0f4e-489d-4c54-8667-5e3433e15aa1',
        type: 'access',
      })
        .setProtectedHeader({ alg: 'RS256', kid: config.jwt.kid })
        .setIssuer(config.jwt.issuer)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
        .sign(await getSigningKey());
      const res = await request(app)
        .get('/api/v1/auth/mfa/status')
        .set('Authorization', `Bearer ${expiredToken}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_INVALID_TOKEN');
    });

    it('also invalidates the paired refresh token when provided', async () => {
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: FIXTURE_USER.email,
        password: FIXTURE_USER.plaintextPassword,
        organizationSlug: FIXTURE_ORG.slug,
      });
      const { accessToken, refreshToken } = loginRes.body;

      await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ refreshToken });

      const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
      expect(refreshRes.status).toBe(401);
    });
  });
});
