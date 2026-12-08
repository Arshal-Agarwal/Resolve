const { SignJWT } = require('jose');
const config = require('../config');

async function createServiceToken() {
  return new SignJWT({ service: 'authentication-service', type: 'service' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(config.dependencies.internalJwtIssuer)
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(new TextEncoder().encode(config.dependencies.internalJwtSecret));
}

module.exports = { createServiceToken };
