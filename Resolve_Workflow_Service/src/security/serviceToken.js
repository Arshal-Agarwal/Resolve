const { SignJWT } = require("jose");
const env = require("../config/env");

async function createServiceToken() {
    const key = new TextEncoder().encode(env.internalJwtSecret);
    return new SignJWT({ service: "workflow-service", type: "service" })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer(env.internalJwtIssuer)
        .setIssuedAt()
        .setExpirationTime("60s")
        .sign(key);
}

module.exports = { createServiceToken };
