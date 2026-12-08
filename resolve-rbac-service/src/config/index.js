require('dotenv').config();

function toBool(value) {
  return String(value).toLowerCase() === 'true';
}

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(`Missing required environment variable: ${name}`);
  return value.trim();
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4300),
  logLevel: process.env.LOG_LEVEL || 'info',

  db: {
    connectionString: required('DATABASE_URL'),
  },

  redis: {
    url: required('REDIS_URL'),
    keyPrefix: process.env.REDIS_KEY_PREFIX || 'resolve:rbac:',
  },

  cache: {
    permissionTtlSeconds: Number(process.env.PERMISSION_CACHE_TTL_SECONDS || 60),
  },

  auth: {
    useMockJwks: toBool(process.env.USE_MOCK_JWKS ?? 'false'),
    authenticationServiceUrl: required('AUTHENTICATION_SERVICE_URL'),
    internalServiceToken: required('INTERNAL_SERVICE_TOKEN'),
    // Contract §3: verification must check `iss` matches Authentication Service's issuer.
    issuer: process.env.AUTH_ISSUER || 'resolve-authentication-service',
  },
};

module.exports = config;
