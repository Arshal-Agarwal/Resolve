require("./testEnv");

const assert = require("node:assert/strict");
const { before, describe, it } = require("node:test");
const { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } = require("jose");
const { createAuthenticate } = require("../src/middleware/auth");

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";

describe("Document Service access-token authentication", () => {
    let privateKey;
    let jwks;
    const issuer = "resolve-authentication-service";

    before(async () => {
        const keys = await generateKeyPair("RS256");
        privateKey = keys.privateKey;
        const publicJwk = await exportJWK(keys.publicKey);
        jwks = createLocalJWKSet({
            keys: [{ ...publicJwk, kid: "test-key", alg: "RS256", use: "sig" }]
        });
    });

    async function signToken(claims = {}) {
        return new SignJWT({
            tenantId,
            email: "caller@resolve.test",
            tokenId: "session-123",
            type: "access",
            ...claims
        })
            .setProtectedHeader({ alg: "RS256", kid: "test-key" })
            .setIssuer(issuer)
            .setSubject(userId)
            .setIssuedAt()
            .setExpirationTime("5m")
            .sign(privateKey);
    }

    async function authenticate(token, redis) {
        const middleware = createAuthenticate({ jwks, redis, issuer });
        const req = {
            get: () => token ? `Bearer ${token}` : undefined
        };
        return new Promise((resolve) => {
            middleware(req, {}, (error) => resolve({ error, req }));
        });
    }

    it("accepts a signed, active access token and binds caller identity from its claims", async () => {
        const token = await signToken();
        const result = await authenticate(token, { get: async () => null });

        assert.equal(result.error, undefined);
        assert.deepEqual(result.req.user, { userId, tenantId, principalId: userId });
        assert.equal(result.req.accessToken, token);
    });

    it("rejects malformed, expired, wrong-type, and invalidly signed credentials", async () => {
        const wrongType = await signToken({ type: "refresh" });
        const expired = await new SignJWT({
            tenantId,
            email: "caller@resolve.test",
            tokenId: "expired",
            type: "access"
        })
            .setProtectedHeader({ alg: "RS256", kid: "test-key" })
            .setIssuer(issuer)
            .setSubject(userId)
            .setIssuedAt()
            .setExpirationTime("-1s")
            .sign(privateKey);

        for (const token of ["not-a-jwt", wrongType, expired]) {
            const result = await authenticate(token, { get: async () => null });
            assert.equal(result.error.status, 401);
        }

        const otherKeys = await generateKeyPair("RS256");
        const forged = await new SignJWT({
            tenantId,
            email: "caller@resolve.test",
            tokenId: "forged",
            type: "access"
        })
            .setProtectedHeader({ alg: "RS256", kid: "test-key" })
            .setIssuer(issuer)
            .setSubject(userId)
            .setIssuedAt()
            .setExpirationTime("5m")
            .sign(otherKeys.privateKey);
        assert.equal((await authenticate(forged, { get: async () => null })).error.status, 401);

        const result = await authenticate(undefined, { get: async () => null });
        assert.equal(result.error.status, 401);
    });

    it("rejects revoked tokens and suspended or revoked tenant memberships", async () => {
        const token = await signToken({ principalId: "principal-1" });
        const keys = [
            "session:revoked:session-123",
            `organization:suspended:${tenantId}`,
            `organization:membership-revoked:principal-1:${tenantId}`
        ];
        const expectedStatuses = [401, 403, 403];

        for (let index = 0; index < keys.length; index += 1) {
            const result = await authenticate(token, {
                get: async (key) => key === keys[index] ? "revoked" : null
            });
            assert.equal(result.error.status, expectedStatuses[index]);
        }
    });

    it("fails closed when the revocation store is unavailable", async () => {
        const token = await signToken();
        const result = await authenticate(token, {
            get: async () => {
                throw new Error("Redis unavailable");
            }
        });
        assert.equal(result.error.status, 503);
        assert.equal(result.error.code, "AUTHENTICATION_UNAVAILABLE");
    });
});
