Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: process.env.DOCUMENT_TEST_DATABASE_URL || "postgresql://test:test@localhost:5432/test",
    S3_ENDPOINT: "http://localhost:8333",
    S3_ACCESS_KEY: "test-access-key",
    S3_SECRET_KEY: "test-secret-key",
    S3_BUCKET: "test-documents",
    S3_REGION: "us-east-1",
    KAFKA_BOOTSTRAP_SERVERS: "localhost:9092",
    KAFKA_TOPIC: "resolve.document.uploaded",
    JWT_JWKS_URL: "http://localhost:4001/.well-known/jwks.json",
    JWT_ISSUER: "resolve-authentication-service",
    REDIS_URL: "redis://localhost:6379",
    INTERNAL_SERVICE_TOKEN: "test-internal-service-token-0123456789",
    RBAC_SERVICE_URL: "http://localhost:4300",
    USER_TEAM_SERVICE_URL: "http://localhost:8080",
    CASE_MANAGEMENT_SERVICE_URL: "http://localhost:3002",
    WORKFLOW_SERVICE_URL: "http://localhost:3004"
});
