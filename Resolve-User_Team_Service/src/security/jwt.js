const jwksByUrl = new Map();
let joseModule;

function getJose() {
  if (!joseModule) joseModule = import('jose');
  return joseModule;
}

async function getRemoteJwks(url) {
  if (!jwksByUrl.has(url)) {
    jwksByUrl.set(
      url,
      getJose().then(({ createRemoteJWKSet }) => createRemoteJWKSet(new URL(url))),
    );
  }
  return jwksByUrl.get(url);
}

function createJwtVerifier(secret, issuer, jwksUrl = process.env.JWT_JWKS_URL) {
  const key = secret ? new TextEncoder().encode(secret) : null;
  if (!jwksUrl && !key) throw new Error('JWT_JWKS_URL or JWT_SECRET is required');
  return {
    async verify(token) {
      const { jwtVerify } = await getJose();
      const jwks = jwksUrl ? await getRemoteJwks(jwksUrl) : null;
      const options = jwks ? { algorithms: ['RS256'] } : { algorithms: ['HS256'] };
      if (issuer) options.issuer = issuer;
      const { payload } = await jwtVerify(token, jwks || key, options);
      if (
        typeof payload.sub !== 'string' ||
        typeof payload.tenantId !== 'string' ||
        typeof payload.tokenId !== 'string' ||
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number' ||
        payload.type !== 'access' ||
        (payload.principalId !== undefined && typeof payload.principalId !== 'string')
      ) throw new Error('Invalid token payload');
      return {
        userId: payload.sub,
        tenantId: payload.tenantId,
        tokenId: payload.tokenId,
        ...(typeof payload.principalId === 'string' ? { principalId: payload.principalId } : {}),
      };
    },
  };
}
module.exports = { createJwtVerifier };