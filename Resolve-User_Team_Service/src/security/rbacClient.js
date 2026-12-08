const { HttpError } = require('../middleware/errorHandler');

function getServiceUrl() {
  const serviceUrl = process.env.RBAC_SERVICE_URL;
  if (!serviceUrl) throw new HttpError(503, 'RBAC_UNAVAILABLE', 'Authorization service is not configured');
  return serviceUrl.replace(/\/$/, '');
}

async function request(path, accessToken, options = {}) {
  let response;
  try {
    response = await fetch(
      `${getServiceUrl()}${path}`,
      {
        method: options.method || 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.body ? { 'content-type': 'application/json' } : {}),
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(3000),
      },
    );
  } catch {
    throw new HttpError(503, 'RBAC_UNAVAILABLE', 'Authorization service is temporarily unavailable');
  }

  let body = null;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      if (response.ok) {
        throw new HttpError(503, 'RBAC_INVALID_RESPONSE', 'Authorization service returned an invalid response');
      }
    }
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new HttpError(401, 'AUTH_MISSING_TOKEN', 'Authentication token is no longer valid');
    }
    if (response.status === 403) {
      throw new HttpError(403, 'RBAC_FORBIDDEN', 'Caller may not manage this user role');
    }
    if (response.status >= 500) {
      throw new HttpError(503, 'RBAC_UNAVAILABLE', 'Authorization service is temporarily unavailable');
    }
    const error = body && (body.error || body);
    throw new HttpError(
      response.status,
      (error && error.code) || 'RBAC_REQUEST_FAILED',
      (error && error.message) || 'Authorization service rejected the request',
    );
  }
  return body;
}

async function getUserPermissions(accessToken, userId, organizationId) {
  const body = await request(
    `/api/v1/rbac/users/${encodeURIComponent(userId)}/permissions`,
    accessToken,
  );
  if (
    !body ||
    typeof body !== 'object' ||
    body.userId !== userId ||
    body.organizationId !== organizationId ||
    !Array.isArray(body.permissions) ||
    body.permissions.some((permission) => typeof permission !== 'string')
  ) {
    throw new HttpError(503, 'RBAC_INVALID_RESPONSE', 'Authorization service returned an invalid response');
  }
  return body.permissions;
}

async function getUserRoles(accessToken, userId) {
  const body = await request(
    `/api/v1/rbac/users/${encodeURIComponent(userId)}/roles`,
    accessToken,
  );
  if (
    !body ||
    !Array.isArray(body.roles) ||
    body.roles.some((role) =>
      !role ||
      typeof role.id !== 'string' ||
      typeof role.name !== 'string' ||
      typeof role.isPrimary !== 'boolean'
    )
  ) {
    throw new HttpError(503, 'RBAC_INVALID_RESPONSE', 'Authorization service returned an invalid role response');
  }
  return body.roles;
}

async function assignUserRole(accessToken, userId, roleId, isPrimary) {
  const body = await request(
    `/api/v1/rbac/users/${encodeURIComponent(userId)}/roles`,
    accessToken,
    { method: 'POST', body: { roleId, ...(isPrimary !== undefined ? { isPrimary } : {}) } },
  );
  if (
    !body ||
    body.userId !== userId ||
    body.roleId !== roleId ||
    typeof body.isPrimary !== 'boolean'
  ) {
    throw new HttpError(503, 'RBAC_INVALID_RESPONSE', 'Authorization service returned an invalid role assignment');
  }
  return body;
}

async function revokeUserRole(accessToken, userId, roleId) {
  await request(
    `/api/v1/rbac/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
    accessToken,
    { method: 'DELETE' },
  );
}

module.exports = { getUserPermissions, getUserRoles, assignUserRole, revokeUserRole };
