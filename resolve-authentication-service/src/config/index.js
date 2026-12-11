require('dotenv').config();

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function toBool(value) {
  return String(value).toLowerCase() === 'true';
}

const emailPort = Number(process.env.SMTP_PORT || 587);
const emailSecure = toBool(process.env.SMTP_SECURE ?? String(emailPort === 465));
const emailUser = process.env.SMTP_USER || '';

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4001),
  logLevel: process.env.LOG_LEVEL || 'info',

  redis: {
    url: required('REDIS_URL'),
    keyPrefix: process.env.REDIS_KEY_PREFIX || 'resolve:auth:',
  },

  dependencies: {
    useMocks: toBool(process.env.USE_MOCKS ?? 'false'),
    userTeamServiceUrl: required('USER_TEAM_SERVICE_URL'),
    organizationServiceUrl: required('ORGANIZATION_SERVICE_URL'),
    rbacServiceUrl: required('RBAC_SERVICE_URL'),
    internalServiceToken: required('INTERNAL_SERVICE_TOKEN'),
    internalJwtSecret: required('INTERNAL_JWT_SECRET'),
    internalJwtIssuer: process.env.INTERNAL_JWT_ISSUER || 'resolve-internal-services',
  },

  jwt: {
    kid: process.env.JWT_KID || '2026-09-key-1',
    issuer: process.env.JWT_ISSUER || 'resolve-authentication-service',
    privateKeyPath: process.env.JWT_PRIVATE_KEY_PATH || 'src/keys/private.pem',
    publicKeyPath: process.env.JWT_PUBLIC_KEY_PATH || 'src/keys/public.pem',
    privateKeyPem: process.env.JWT_PRIVATE_KEY_PEM || '',
    publicKeyPem: process.env.JWT_PUBLIC_KEY_PEM || '',
    accessTokenTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 3600),
    refreshTokenTtlSeconds: Number(process.env.REFRESH_TOKEN_TTL_SECONDS || 2592000),
  },

  rateLimit: {
    loginMaxAttempts: Number(process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS || 10),
    loginWindowSeconds: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS || 900),
    // Added per Schema §13 item 7 ("rate limiting is mandatory for login AND
    // reset endpoints") - password-reset/request previously had no limit at all.
    passwordResetMaxAttempts: Number(process.env.PASSWORD_RESET_RATE_LIMIT_MAX_ATTEMPTS || 5),
    passwordResetWindowSeconds: Number(process.env.PASSWORD_RESET_RATE_LIMIT_WINDOW_SECONDS || 900),
  },

  mfa: {
    // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
    encryptionKey: process.env.MFA_ENCRYPTION_KEY || '',
    issuer: process.env.MFA_ISSUER || 'Resolve',
  },

  passwordReset: {
    tokenTtlSeconds: Number(process.env.PASSWORD_RESET_TOKEN_TTL_SECONDS || 1800), // ~30 min, Contract §8
  },
  invitation: {
    tokenTtlSeconds: Number(process.env.INVITATION_TOKEN_TTL_SECONDS || 259200),
  },

  sessionCookie: {
    name: process.env.REFRESH_COOKIE_NAME || 'resolve_refresh',
    secure: toBool(process.env.REFRESH_COOKIE_SECURE ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false')),
    sameSite: process.env.REFRESH_COOKIE_SAME_SITE || 'Lax',
  },

  web: {
    allowedOrigins: (process.env.WEB_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    baseUrl: process.env.WEB_BASE_URL || 'http://localhost:5173',
  },

  email: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: emailPort,
    secure: emailSecure,
    requireTLS: !emailSecure,
    user: emailUser,
    password: process.env.SMTP_PASSWORD || '',
    from:
      process.env.EMAIL_FROM ||
      (emailUser ? `Resolve <${emailUser}>` : 'Resolve <no-reply@resolve.local>'),
  },
};

module.exports = config;
