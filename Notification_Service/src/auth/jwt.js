const { z } = require("zod");
const { AppError } = require("../errors");

const uuid = z.string().uuid();

async function createJwtVerifier({ jwksUrl, issuer, redis }) {
    const { createRemoteJWKSet, errors: joseErrors, jwtVerify } = await import("jose");
    const jwks = createRemoteJWKSet(new URL(jwksUrl));

    return {
        async verify(token) {
            let payload;
            try {
                ({ payload } = await jwtVerify(token, jwks, {
                    issuer,
                    algorithms: ["RS256"]
                }));
            } catch (error) {
                if (error instanceof joseErrors.JOSEError) {
                    throw new AppError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
                }
                throw new AppError(503, "AUTH_PROVIDER_UNAVAILABLE", "Authentication could not be verified");
            }

            const userId = uuid.safeParse(payload.sub);
            const tenantId = uuid.safeParse(payload.tenantId);
            const tokenId = uuid.safeParse(payload.tokenId);
            if (!userId.success || !tenantId.success || !tokenId.success ||
                payload.type !== "access" || typeof payload.iat !== "number" ||
                typeof payload.exp !== "number") {
                throw new AppError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
            }

            try {
                const revoked = await redis.get(`session:revoked:${tokenId.data}`);
                const suspended = await redis.get(`organization:suspended:${tenantId.data}`);
                const principalId = typeof payload.principalId === "string"
                    ? payload.principalId
                    : userId.data;
                const membershipRevoked = await redis.get(
                    `organization:membership-revoked:${principalId}:${tenantId.data}`
                );
                if (revoked !== null) {
                    throw new AppError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
                }
                if (suspended !== null) {
                    throw new AppError(409, "ORGANIZATION_INACTIVE", "Organization is not active");
                }
                if (membershipRevoked !== null) {
                    throw new AppError(403, "ORG_MEMBERSHIP_REVOKED", "Organization membership is no longer active");
                }
                return { userId: userId.data, tenantId: tenantId.data };
            } catch (error) {
                if (error instanceof AppError) throw error;
                throw new AppError(503, "AUTH_STATE_UNAVAILABLE", "Authentication state could not be verified");
            }
        }
    };
}

module.exports = { createJwtVerifier };
