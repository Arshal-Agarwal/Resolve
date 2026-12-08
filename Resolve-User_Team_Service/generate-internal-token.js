require('dotenv').config();
const { SignJWT } = require('jose');

async function main()
{
    if (!process.env.INTERNAL_JWT_SECRET || process.env.INTERNAL_JWT_SECRET.length < 32) {
        throw new Error('INTERNAL_JWT_SECRET must be set and at least 32 characters');
    }
    if (!process.env.INTERNAL_JWT_ISSUER) {
        throw new Error('INTERNAL_JWT_ISSUER must be set');
    }
    const secret = new TextEncoder().encode(process.env.INTERNAL_JWT_SECRET);

    const token = await new SignJWT({ service: process.env.INTERNAL_SERVICE_NAME || 'user-service', type: 'service' })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer(process.env.INTERNAL_JWT_ISSUER)
        .setIssuedAt()
        .setExpirationTime('8h')
        .sign(secret);

    console.log(token);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});