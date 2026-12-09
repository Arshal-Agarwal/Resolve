const { z } = require("zod");
const { ApiError } = require("../errors");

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
                    throw new ApiError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
                }
                throw new ApiError(503, "AUTH_PROVIDER_UNAVAILABLE", "Authentication could not be verified");
            }

            const userId = uuid.safeParse(payload.sub);
            const tenantId = uuid.safeParse(payload.tenantId);
            const tokenId = uuid.safeParse(payload.tokenId);
            if (!userId.success || !tenantId.success || !tokenId.success ||
                payload.type !== "access" || typeof payload.iat !== "number" ||
                typeof payload.exp !== "number") {
                throw new ApiError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
            }

            try {
                const revoked = await redis.get(`session:revoked:${tokenId.data}`);
                const suspended = await redis.get(`organization:suspended:${tenantId.data}`);
                const principalId = typeof payload.principalId === "string" ? payload.principalId : userId.data;
                const membershipRevoked = await redis.get(
                    `organization:membership-revoked:${principalId}:${tenantId.data}`
                );
                if (revoked !== null) {
                    throw new ApiError(401, "AUTH_INVALID_TOKEN", "Authentication token is invalid");
                }
                if (suspended !== null) {
                    throw new ApiError(409, "ORGANIZATION_INACTIVE", "Organization is not active");
                }
                if (membershipRevoked !== null) {
                    throw new ApiError(403, "ORG_MEMBERSHIP_REVOKED", "Organization membership is no longer active");
                }
                return { userId: userId.data, tenantId: tenantId.data };
            } catch (error) {
                if (error instanceof ApiError) throw error;
                throw new ApiError(503, "AUTH_STATE_UNAVAILABLE", "Authentication state could not be verified");
            }
        }
    };
}

function createAuthenticate(verifier) {
    return async function authenticate(req, _res, next) {
        try {
            const match = (req.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
            if (!match) {
                throw new ApiError(401, "AUTH_MISSING_TOKEN", "Authentication required");
            }
            const principal = await verifier.verify(match[1]);
            req.userId = principal.userId;
            req.organizationId = principal.tenantId;
            req.accessToken = match[1];
            return next();
        } catch (error) {
            return next(error);
        }
    };
}

module.exports = { createJwtVerifier, createAuthenticate };
