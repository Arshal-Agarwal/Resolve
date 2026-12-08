const { jwtVerify, createRemoteJWKSet, errors } = require("jose");
const { z } = require("zod");
const env = require("../config/env");
const { getRedisClient } = require("../cache/redisClient");
const { AppError } = require("../errors/AppError");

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

function createAuthenticate({ jwks, redis, issuer }) {
    return async function authenticate(req, res, next) {
        const authorization = req.get("authorization") || "";
        const match = authorization.match(/^Bearer\s+(\S+)$/i);
        if (!match) {
            return next(new AppError(401, "AUTH_INVALID_TOKEN", "A valid access token is required"));
        }

        const token = match[1];
        let payload;
        try {
            const verified = await jwtVerify(token, jwks, {
                issuer,
                algorithms: ["RS256"]
            });
            payload = verified.payload;
        } catch (error) {
            if (isJwksUnavailable(error)) {
                return next(new AppError(503, "AUTHENTICATION_UNAVAILABLE", "Authentication verification is temporarily unavailable", { cause: error }));
            }
            return next(new AppError(401, "AUTH_INVALID_TOKEN", "Access token is missing, malformed, expired, or invalid", { cause: error }));
        }

        const claims = accessClaimsSchema.safeParse(payload);
        if (!claims.success) {
            return next(new AppError(401, "AUTH_INVALID_TOKEN", "Access token claims are invalid"));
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
                return next(new AppError(401, "AUTH_TOKEN_REVOKED", "Access token has been revoked"));
            }
            if (markers[1] !== null) {
                return next(new AppError(403, "ORGANIZATION_INACTIVE", "Organization is not active"));
            }
            if (markers[2] !== null) {
                return next(new AppError(403, "ORG_MEMBERSHIP_REVOKED", "Organization membership is no longer active"));
            }
        } catch (error) {
            return next(new AppError(503, "AUTHENTICATION_UNAVAILABLE", "Authentication state is temporarily unavailable", { cause: error }));
        }

        req.user = { userId: sub, tenantId, principalId: principalId || sub };
        req.accessToken = token;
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

const authenticate = createAuthenticate({
    jwks: getJwks(),
    redis: getRedisClient,
    issuer: env.jwtIssuer
});

module.exports = { authenticate, createAuthenticate };
