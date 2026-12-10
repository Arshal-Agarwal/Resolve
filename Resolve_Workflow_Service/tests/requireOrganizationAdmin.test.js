const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequireOrganizationAdmin } = require("../src/middleware/requireOrganizationAdmin");

const request = {
    organizationId: "11111111-1111-4111-8111-111111111111",
    userId: "33333333-3333-4333-8333-333333333333"
};

test("organization administrator middleware passes authorized users", async () => {
    const middleware = createRequireOrganizationAdmin(async ({ organizationId, userId }) => {
        assert.equal(organizationId, request.organizationId);
        assert.equal(userId, request.userId);
        return true;
    });
    let nextError;

    await new Promise((resolve) => {
        middleware(request, {}, (error) => {
            nextError = error;
            resolve();
        });
    });

    assert.equal(nextError, undefined);
});

test("organization administrator middleware rejects other workflow managers", async () => {
    const middleware = createRequireOrganizationAdmin(async () => false);
    let nextError;

    await new Promise((resolve) => {
        middleware(request, {}, (error) => {
            nextError = error;
            resolve();
        });
    });

    assert.equal(nextError.status, 403);
    assert.equal(nextError.code, "ORG_ADMIN_REQUIRED");
});

test("organization administrator lookup errors are forwarded", async () => {
    const failure = new Error("RBAC lookup failed");
    const middleware = createRequireOrganizationAdmin(async () => {
        throw failure;
    });
    let nextError;

    await new Promise((resolve) => {
        middleware(request, {}, (error) => {
            nextError = error;
            resolve();
        });
    });

    assert.equal(nextError, failure);
});
