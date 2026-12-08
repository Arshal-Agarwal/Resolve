const config = require('../config');

function readCookie(req, name) {
  const cookieHeader = req.get('cookie') || '';
  for (const entry of cookieHeader.split(';')) {
    const separator = entry.indexOf('=');
    if (separator < 0 || entry.slice(0, separator).trim() !== name) continue;
    return entry.slice(separator + 1).trim();
  }
  return null;
}

function isBrowserRequest(req) {
  return Boolean(req.get('origin') && config.web.allowedOrigins.includes(req.get('origin')));
}

function refreshTokenFromRequest(req) {
  const cookieToken = readCookie(req, config.sessionCookie.name);
  if (cookieToken) return cookieToken;
  return isBrowserRequest(req) ? null : req.body?.refreshToken || null;
}

function setRefreshCookie(res, token, ttlSeconds) {
  const attributes = [
    `${config.sessionCookie.name}=${token}`,
    'HttpOnly',
    'Path=/api/v1/auth',
    `Max-Age=${ttlSeconds}`,
    `SameSite=${config.sessionCookie.sameSite}`,
  ];
  if (config.sessionCookie.secure) attributes.push('Secure');
  res.append('Set-Cookie', attributes.join('; '));
}

function clearRefreshCookie(res) {
  const attributes = [
    `${config.sessionCookie.name}=`,
    'HttpOnly',
    'Path=/api/v1/auth',
    'Max-Age=0',
    `SameSite=${config.sessionCookie.sameSite}`,
  ];
  if (config.sessionCookie.secure) attributes.push('Secure');
  res.append('Set-Cookie', attributes.join('; '));
}

function respondWithTokenPair(req, res, result) {
  if (isBrowserRequest(req) && result.refreshToken) {
    setRefreshCookie(res, result.refreshToken, result.refreshTokenTtlSeconds);
    const browserResponse = { ...result };
    delete browserResponse.refreshToken;
    delete browserResponse.refreshTokenTtlSeconds;
    return res.status(200).json(browserResponse);
  }
  return res.status(200).json(result);
}

module.exports = {
  clearRefreshCookie,
  isBrowserRequest,
  readCookie,
  refreshTokenFromRequest,
  respondWithTokenPair,
  setRefreshCookie,
};
