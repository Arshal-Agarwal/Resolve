const test = require("node:test");
const assert = require("node:assert/strict");

const validation = require("../src/cases/cases.validation");

function runMiddleware(middleware, req) {
    return new Promise((resolve, reject) => {
        middleware(req, {}, (error) => error ? reject(error) : resolve(req));
    });
}

test("create validation normalizes single assignments and canonicalizes priority", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const req = { body: { title: "  Review  ", priority: "high", assignedUserId: userId } };

    await runMiddleware(validation.validateCreateCase, req);

    assert.deepEqual(req.validatedBody, {
        title: "Review",
        summary: "",
        priority: "HIGH",
        workflowApprovalReasons: {},
        assignedUserIds: [userId]
    });
});

test("create validation rejects duplicate assignment IDs and conflicting aliases", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const duplicate = { body: { title: "Review", assignedUserIds: [userId, userId] } };
    const conflicting = {
        body: {
            title: "Review",
            assignedUserId: userId,
            assignedUserIds: []
        }
    };

    await assert.rejects(runMiddleware(validation.validateCreateCase, duplicate), {
        status: 400,
        code: "CASE_VALIDATION_ERROR"
    });
    await assert.rejects(runMiddleware(validation.validateCreateCase, conflicting), {
        status: 400,
        code: "CASE_VALIDATION_ERROR"
    });
});

test("UUID assignments are canonicalized before duplicate detection", async () => {
    const upper = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
    const lower = upper.toLowerCase();
    const req = { body: { title: "Review", assignedUserIds: [upper, lower] } };

    await assert.rejects(runMiddleware(validation.validateCreateCase, req), {
        status: 400,
        code: "CASE_VALIDATION_ERROR"
    });

    const single = { body: { title: "Review", assignedUserId: upper } };
    await runMiddleware(validation.validateCreateCase, single);
    assert.deepEqual(single.validatedBody.assignedUserIds, [lower]);
});

test("CRUD input does not accept a UI status as an arbitrary state change", async () => {
    await assert.rejects(
        runMiddleware(validation.validateUpdateCase, { body: { status: "resolved" } }),
        { status: 400, code: "CASE_VALIDATION_ERROR" }
    );
});

test("assignment changes are separate from public metadata updates", async () => {
    await assert.rejects(
        runMiddleware(validation.validateUpdateCase, {
            body: { assignedUserIds: ["11111111-1111-4111-8111-111111111111"] }
        }),
        { status: 400, code: "CASE_VALIDATION_ERROR" }
    );
    const req = {
        body: { assignedUserIds: ["11111111-1111-4111-8111-111111111111"] }
    };
    await runMiddleware(validation.validateAssignment, req);
    assert.deepEqual(req.validatedBody.assignedUserIds, ["11111111-1111-4111-8111-111111111111"]);
});

test("workflow stage advancement requires a non-empty conviction note", async () => {
    await assert.rejects(
        runMiddleware(validation.validateWorkflowStageAdvance, { body: { convictionNote: " " } }),
        { status: 400, code: "CASE_VALIDATION_ERROR" }
    );
    const req = { body: { convictionNote: "Evidence confirms the next stage is appropriate." } };
    await runMiddleware(validation.validateWorkflowStageAdvance, req);
    assert.equal(req.validatedBody.convictionNote, "Evidence confirms the next stage is appropriate.");
});

test("If-Match requires a positive safe integer version", () => {
    assert.throws(() => validation.getExpectedVersion({ get: () => undefined }), {
        status: 428,
        code: "CASE_VERSION_REQUIRED"
    });
    assert.equal(validation.getExpectedVersion({ get: () => '"12"' }), 12);
    assert.throws(() => validation.getExpectedVersion({ get: () => "0" }), {
        status: 400,
        code: "CASE_INVALID_VERSION"
    });
});
