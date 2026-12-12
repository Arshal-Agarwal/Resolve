require("./testEnv");

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { getCaseAuthorizationContext } = require("../src/services/caseClient");
const { getDocumentResource } = require("../src/services/workflowClient");
const { getCurrentTeamIds } = require("../src/services/userTeamClient");
const { checkPermission, checkRecordAccess } = require("../src/services/permissionClient");
const { AppError } = require("../src/errors/AppError");

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const caseId = "33333333-3333-4333-8333-333333333333";
const teamId = "44444444-4444-4444-8444-444444444444";

function caseResponse(overrides = {}) {
    return {
        resourceType: "case",
        resourceId: caseId,
        organizationId: tenantId,
        creatorUserId: userId,
        ownerUserId: null,
        assignedUserIds: [],
        assignedTeamIds: [teamId],
        assignedRoleIds: [],
        relatedUserIds: [],
        relatedRoleIds: [],
        ...overrides
    };
}

describe("Document Service dependency clients", () => {
    it("validates Workflow resources against the requested tenant and forwards its service credential", async () => {
        const originalFetch = global.fetch;
        let request;
        global.fetch = async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify({
                resourceType: "workflow_task",
                resourceId: caseId,
                organizationId: tenantId,
                caseId,
                assigneeUserId: userId
            }), { status: 200 });
        };
        try {
            const result = await getDocumentResource({
                resourceType: "workflow_task",
                resourceId: caseId,
                tenantId
            });
            assert.equal(result.caseId, caseId);
            assert.equal(result.assigneeUserId, userId);
            assert.match(request.url, /\/internal\/v1\/document-resources\/workflow_task\//);
            assert.match(request.url, new RegExp(`organizationId=${tenantId}`));
            assert.equal(request.options.headers["x-internal-service-token"], process.env.INTERNAL_SERVICE_TOKEN);

            global.fetch = async () => new Response(JSON.stringify({
                resourceType: "workflow_task",
                resourceId: caseId,
                organizationId: "66666666-6666-4666-8666-666666666666",
                caseId
            }), { status: 200 });
            await assert.rejects(
                getDocumentResource({ resourceType: "workflow_task", resourceId: caseId, tenantId }),
                (error) => error instanceof AppError && error.status === 502
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("treats missing Workflow resources as not found and rejects incomplete ownership context", async () => {
        const originalFetch = global.fetch;
        try {
            global.fetch = async () => new Response(null, { status: 404 });
            assert.equal(await getDocumentResource({
                resourceType: "approval",
                resourceId: caseId,
                tenantId
            }), null);

            global.fetch = async () => new Response(JSON.stringify({
                resourceType: "approval",
                resourceId: caseId,
                organizationId: tenantId,
                caseId: null
            }), { status: 200 });
            await assert.rejects(
                getDocumentResource({ resourceType: "approval", resourceId: caseId, tenantId }),
                (error) => error instanceof AppError && error.status === 502
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("accepts workflow template task resources without a parent case", async () => {
        const originalFetch = global.fetch;
        global.fetch = async (url) => {
            assert.match(String(url), new RegExp(`userId=${userId}`));
            return new Response(JSON.stringify({
                resourceType: "workflow_task",
                resourceId: caseId,
                organizationId: tenantId,
                caseId: null,
                organizationAdmin: true
            }), { status: 200 });
        };
        try {
            const result = await getDocumentResource({
                resourceType: "workflow_task",
                resourceId: caseId,
                tenantId,
                userId
            });
            assert.equal(result.caseId, null);
            assert.equal(result.organizationAdmin, true);
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("forwards the actor when checking workflow definition edit access", async () => {
        const originalFetch = global.fetch;
        let requestUrl;
        global.fetch = async (url) => {
            requestUrl = url;
            return new Response(JSON.stringify({
                resourceType: "workflow",
                resourceId: caseId,
                organizationId: tenantId,
                caseId: null,
                organizationAdmin: false
            }), { status: 200 });
        };
        try {
            const result = await getDocumentResource({
                resourceType: "workflow",
                resourceId: caseId,
                tenantId,
                userId
            });
            assert.equal(result.organizationAdmin, false);
            assert.match(requestUrl, new RegExp(`userId=${userId}`));
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("forwards actor authentication when checking approval attachment access", async () => {
        const originalFetch = global.fetch;
        const accessToken = "caller-token";
        let request;
        global.fetch = async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify({
                resourceType: "approval",
                resourceId: caseId,
                organizationId: tenantId,
                caseId,
                caseAssignee: true
            }), { status: 200 });
        };
        try {
            const result = await getDocumentResource({
                resourceType: "approval",
                resourceId: caseId,
                tenantId,
                userId,
                accessToken
            });
            assert.equal(result.caseAssignee, true);
            assert.match(request.url, new RegExp(`userId=${userId}`));
            assert.equal(request.options.headers["x-actor-access-token"], accessToken);
            assert.equal(
                request.options.headers["x-internal-service-token"],
                process.env.INTERNAL_SERVICE_TOKEN
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("validates the Case snapshot and forwards both internal and caller credentials", async () => {
        const originalFetch = global.fetch;
        let request;
        global.fetch = async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify(caseResponse()), {
                status: 200,
                headers: { "content-type": "application/json" }
            });
        };
        try {
            const result = await getCaseAuthorizationContext({ caseId, accessToken: "caller-token" });
            assert.equal(result.resourceId, caseId);
            assert.match(request.url, /\/internal\/v1\/cases\/.*\/authorization-context$/);
            assert.equal(request.options.headers.authorization, "Bearer caller-token");
            assert.equal(request.options.headers["x-internal-service-token"], process.env.INTERNAL_SERVICE_TOKEN);
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("returns not-found for missing cases and rejects malformed Case responses", async () => {
        const originalFetch = global.fetch;
        try {
            global.fetch = async () => new Response(null, { status: 404 });
            assert.equal(await getCaseAuthorizationContext({ caseId, accessToken: "caller-token" }), null);

            global.fetch = async () => new Response(JSON.stringify({ resourceId: caseId }), { status: 200 });
            await assert.rejects(
                getCaseAuthorizationContext({ caseId, accessToken: "caller-token" }),
                (error) => error instanceof AppError && error.status === 502
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("reads only the caller's current team IDs from the matching active profile", async () => {
        const originalFetch = global.fetch;
        let request;
        global.fetch = async (url, options) => {
            request = { url, options };
            return new Response(JSON.stringify({
                id: userId,
                organizationId: tenantId,
                status: "ACTIVE",
                teamIds: [teamId]
            }), { status: 200 });
        };
        try {
            assert.deepEqual(await getCurrentTeamIds({ userId, tenantId, accessToken: "caller-token" }), [teamId]);
            assert.match(request.url, new RegExp(`/api/v1/users/${userId}$`));
            assert.equal(request.options.headers.authorization, "Bearer caller-token");
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("rejects inactive or cross-tenant user profiles", async () => {
        const originalFetch = global.fetch;
        try {
            global.fetch = async () => new Response(JSON.stringify({
                id: userId,
                organizationId: "66666666-6666-4666-8666-666666666666",
                status: "ACTIVE",
                teamIds: [teamId]
            }), { status: 200 });
            await assert.rejects(
                getCurrentTeamIds({ userId, tenantId, accessToken: "caller-token" }),
                (error) => error instanceof AppError && error.status === 502
            );

            global.fetch = async () => new Response(JSON.stringify({
                id: userId,
                organizationId: tenantId,
                status: "INACTIVE",
                teamIds: []
            }), { status: 200 });
            await assert.rejects(
                getCurrentTeamIds({ userId, tenantId, accessToken: "caller-token" }),
                (error) => error instanceof AppError && error.status === 403
            );
        } finally {
            global.fetch = originalFetch;
        }
    });

    it("sends canonical RBAC checks with the internal credential and requires boolean decisions", async () => {
        const originalFetch = global.fetch;
        const requests = [];
        global.fetch = async (url, options) => {
            requests.push({ url, options });
            return new Response(JSON.stringify({ allowed: true }), { status: 200 });
        };
        try {
            assert.equal(await checkPermission({
                userId,
                tenantId,
                permission: "DOCUMENT_UPLOAD",
                accessToken: "caller-token"
            }), true);
            assert.equal(await checkRecordAccess({
                permission: "DOCUMENT_DOWNLOAD",
                teamIds: [teamId],
                recordChain: [caseResponse()],
                accessToken: "caller-token"
            }), true);
            assert.match(requests[0].url, /\/internal\/v1\/authz\/check$/);
            assert.equal(JSON.parse(requests[0].options.body).permission, "DOCUMENT_UPLOAD");
            assert.match(requests[1].url, /\/internal\/v1\/authz\/record-check$/);
            assert.equal(requests[1].options.headers.authorization, "Bearer caller-token");
            assert.equal(requests[1].options.headers["x-internal-service-token"], process.env.INTERNAL_SERVICE_TOKEN);
        } finally {
            global.fetch = originalFetch;
        }
    });
});
