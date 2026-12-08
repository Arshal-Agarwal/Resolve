const http = require('node:http');

describe('RBAC permission client', () => {
  let server;
  let serviceUrl;
  let responseStatus;
  let responseBody;
  let receivedAuthorization;
  let receivedPath;
  let receivedMethod;
  let receivedBody;
  let rbacClient;
  const userId = '9e1071ea-9a3b-4a2f-9e2e-1a2b3c4d5e6f';
  const organizationId = 'e4e6a693-1359-4ad0-b3b3-7c858b2d5f86';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      receivedAuthorization = req.headers.authorization;
      receivedPath = req.url;
      receivedMethod = req.method;
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        receivedBody = Buffer.concat(chunks).toString('utf8');
        if (responseStatus === 204) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(responseStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify(responseBody));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    serviceUrl = `http://127.0.0.1:${server.address().port}`;
    process.env.RBAC_SERVICE_URL = serviceUrl;
    rbacClient = require('../src/security/rbacClient');
  });

  afterAll(async () => {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  beforeEach(() => {
    responseStatus = 200;
    responseBody = { userId, organizationId, permissions: ['USER_READ', 'TEAM_READ'] };
    receivedAuthorization = null;
    receivedPath = null;
    receivedMethod = null;
    receivedBody = null;
  });

  it('forwards the access token and returns RBAC permission codes', async () => {
    const permissions = await rbacClient.getUserPermissions('access-token', userId, organizationId);

    expect(permissions).toEqual(['USER_READ', 'TEAM_READ']);
    expect(receivedAuthorization).toBe('Bearer access-token');
  });

  it('fails closed when RBAC is unavailable', async () => {
    responseStatus = 503;

    await expect(rbacClient.getUserPermissions('access-token', userId, organizationId)).rejects.toMatchObject({
      status: 503,
      code: 'RBAC_UNAVAILABLE',
    });
  });

  it('rejects malformed effective-permission responses', async () => {
    responseBody = null;

    await expect(rbacClient.getUserPermissions('access-token', userId, organizationId)).rejects.toMatchObject({
      status: 503,
      code: 'RBAC_INVALID_RESPONSE',
    });
  });

  it('rejects permissions resolved for a different organization', async () => {
    responseBody.organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    await expect(rbacClient.getUserPermissions('access-token', userId, organizationId)).rejects.toMatchObject({
      status: 503,
      code: 'RBAC_INVALID_RESPONSE',
    });
  });

  it('returns primary-role projections from RBAC', async () => {
      responseBody = {
        roles: [{ id: '33333333-3333-4333-8333-333333333333', name: 'CASE_MANAGER', isPrimary: true }],
      };

      await expect(rbacClient.getUserRoles('access-token', userId)).resolves.toEqual(responseBody.roles);
      expect(receivedPath).toBe(`/api/v1/rbac/users/${userId}/roles`);
  });

  it('forwards role assignment requests and primary marker', async () => {
      const roleId = '33333333-3333-4333-8333-333333333333';
      responseStatus = 201;
      responseBody = { userId, roleId, isPrimary: true };

      await expect(rbacClient.assignUserRole('access-token', userId, roleId, true)).resolves.toEqual(responseBody);
      expect(receivedMethod).toBe('POST');
      expect(receivedPath).toBe(`/api/v1/rbac/users/${userId}/roles`);
      expect(JSON.parse(receivedBody)).toEqual({ roleId, isPrimary: true });
  });

  it('forwards role revocation without expecting a response body', async () => {
      const roleId = '33333333-3333-4333-8333-333333333333';
      responseStatus = 204;

      await expect(rbacClient.revokeUserRole('access-token', userId, roleId)).resolves.toBeUndefined();
      expect(receivedMethod).toBe('DELETE');
      expect(receivedPath).toBe(`/api/v1/rbac/users/${userId}/roles/${roleId}`);
  });
});
