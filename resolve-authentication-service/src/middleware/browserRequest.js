const config = require('../config');
const { fromCode } = require('../errors/AppError');

function requireBrowserOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  const isAllowedOrigin = config.web.allowedOrigins.includes(origin);
  const isSafeMethod = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (!isAllowedOrigin || (!isSafeMethod && req.get('x-resolve-client') !== 'web')) {
    return next(fromCode('AUTH_FORBIDDEN', 'Browser request origin is not allowed.'));
  }
  return next();
}

module.exports = requireBrowserOrigin;
