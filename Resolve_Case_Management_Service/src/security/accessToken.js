const { createRemoteJWKSet, errors, jwtVerify } = require("jose");
const { z } = require("zod");
const env = require("../config/env");
const { getRedisClient } = require("../cache/redisClient");
const { HttpError } = require("../errors/HttpError");

const accessClaimsSchema = z.object({
    sub: z.string().uuid(),
    tenantId: z.string().uuid(),
    email: z.string().email(),
    tokenId: z.string().min(1),
    principalId: z.string().min(1).optional(),
    type: z.literal("access"),
    iat: z.number(),
    exp: z.number()
});

const jwksUnavailableCodes = new Set([
    "ERR_JWKS_TIMEOUT",
    "ECONNREFUSED",
    "ECONNRESET",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EAI_AGAIN"
]);

function isJwksUnavailable(error) {
    return error instanceof errors.JWKSTimeout ||
        jwksUnavailableCodes.has(error && error.code) ||
        (error instanceof TypeError && /fetch|network/i.test(error.message)) ||
        (typeof (error && error.message) === "string" &&
            error.message.includes("Expected 200 OK from the JSON Web Key Set"));
}

function createAccessTokenAuthenticator({ jwks, redis, issuer }) {
    return async function authenticateAccessToken(req, res, next) {
        const match = (req.get("authorization") || "").match(/^Bearer\s+(\S+)$/i);
        if (!match) {
            return next(new HttpError(401, "AUTH_INVALID_TOKEN", "A valid access token is required"));
        }

        let payload;
        try {
            const result = await jwtVerify(match[1], jwks, {
                issuer,
                algorithms: ["RS256"]
            });
            payload = result.payload;
        } catch (error) {
            if (isJwksUnavailable(error)) {
                return next(new HttpError(503, "AUTHENTICATION_UNAVAILABLE", "Authentication verification is temporarily unavailable", undefined, { cause: error }));
            }
            return next(new HttpError(401, "AUTH_INVALID_TOKEN", "Access token is missing, malformed, expired, or invalid", undefined, { cause: error }));
        }

        const claims = accessClaimsSchema.safeParse(payload);
        if (!claims.success) {
            return next(new HttpError(401, "AUTH_INVALID_TOKEN", "Access token claims are invalid"));
        }

        const { sub, tenantId, principalId, tokenId } = claims.data;
        try {
            const redisClient = typeof redis === "function" ? redis() : redis;
            const markers = await Promise.all([
                redisClient.get(`session:revoked:${tokenId}`),
                redisClient.get(`organization:suspended:${tenantId}`),
                redisClient.get(`organization:membership-revoked:${principalId || sub}:${tenantId}`)
            ]);
            if (markers[0] !== null) {
                return next(new HttpError(401, "AUTH_TOKEN_REVOKED", "Access token has been revoked"));
            }
            if (markers[1] !== null) {
                return next(new HttpError(403, "ORGANIZATION_INACTIVE", "Organization is not active"));
            }
            if (markers[2] !== null) {
                return next(new HttpError(403, "ORG_MEMBERSHIP_REVOKED", "Organization membership is no longer active"));
            }
        } catch (error) {
            return next(new HttpError(503, "AUTH_STATE_UNAVAILABLE", "Authentication state could not be verified", undefined, { cause: error }));
        }

        req.userId = sub;
        req.organizationId = tenantId;
        req.principalId = principalId || sub;
        req.accessToken = match[1];
        req.auth = claims.data;
        return next();
    };
}

let jwks;
function getJwks() {
    if (!jwks) {
        jwks = createRemoteJWKSet(new URL(env.jwtJwksUrl), {
            timeoutDuration: env.authServiceTimeoutMs
        });
    }
    return jwks;
}

const authenticateAccessToken = createAccessTokenAuthenticator({
    jwks: getJwks(),
    redis: getRedisClient,
    issuer: env.jwtIssuer
});

module.exports = {
    authenticateAccessToken,
    createAccessTokenAuthenticator
};
