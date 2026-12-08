const { HttpError } = require('../middleware/errorHandler');

async function createInvitation(accessToken, userId, requestHeaders = {}) {
  const serviceUrl = process.env.AUTH_SERVICE_URL;
  if (!serviceUrl) {
    throw new HttpError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Authentication Service is not configured');
  }

  let response;
  try {
    response = await fetch(`${serviceUrl.replace(/\/$/, '')}/api/v1/auth/invitations`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        ...(requestHeaders.origin ? { origin: requestHeaders.origin } : {}),
        ...(requestHeaders.client ? { 'x-resolve-client': requestHeaders.client } : {}),
        ...(requestHeaders.requestId ? { 'x-request-id': requestHeaders.requestId } : {}),
        ...(requestHeaders.traceId ? { 'x-b3-traceid': requestHeaders.traceId } : {}),
      },
      body: JSON.stringify({ userId }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new HttpError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Could not request the user invitation');
  }

  let body = null;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      if (response.ok) {
        throw new HttpError(503, 'AUTH_INVALID_RESPONSE', 'Authentication Service returned an invalid response');
      }
    }
  }
  if (!response.ok) {
    const error = body && (body.error || body);
    const status = response.status >= 400 && response.status < 500 ? response.status : 503;
    throw new HttpError(
      status,
      (error && error.code) || 'AUTH_INVITATION_FAILED',
      (error && error.message) || 'Authentication Service rejected the invitation request',
    );
  }
  if (!body || typeof body.status !== 'string' || typeof body.expiresIn !== 'number') {
    throw new HttpError(503, 'AUTH_INVALID_RESPONSE', 'Authentication Service returned an invalid invitation response');
  }
  return body;
}

module.exports = { createInvitation };
