require("./testEnv");

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const createDocumentAuthorizationService = require("../src/services/documentAuthorizationService").createDocumentAuthorizationService;
const { createDocumentsController } = require("../src/controllers/documentsController");

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const caseId = "33333333-3333-4333-8333-333333333333";
const teamId = "44444444-4444-4444-8444-444444444444";

function caseContext(overrides = {}) {
    return {
        resourceType: "case",
        resourceId: caseId,
        organizationId: tenantId,
        creatorUserId: "55555555-5555-4555-8555-555555555555",
        ownerUserId: null,
        assignedUserIds: [],
        assignedTeamIds: [teamId],
        assignedRoleIds: [],
        relatedUserIds: [],
        relatedRoleIds: [],
        ...overrides
    };
}

describe("Document Service record authorization", () => {
    it("passes authoritative team membership and the case relationship snapshot to RBAC", async () => {
        let recordCheck;
        const service = createDocumentAuthorizationService({
            checkPermission: async () => true,
            getCaseAuthorizationContext: async () => caseContext(),
            getCurrentTeamIds: async () => [teamId],
            checkRecordAccess: async (input) => {
                recordCheck = input;
                return true;
            }
        });

        const decision = await service.authorizeCase({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: { caseId }
        }, "DOCUMENT_READ");

        assert.deepEqual(decision, { allowed: true });
        assert.deepEqual(recordCheck.teamIds, [teamId]);
        assert.equal(recordCheck.recordChain[0].resourceId, caseId);
        assert.equal(recordCheck.recordChain[0].organizationId, tenantId);
        assert.equal(recordCheck.accessToken, "verified-token");
    });

    it("denies without looking up a case when the action permission is missing", async () => {
        let caseLookupCalled = false;
        const service = createDocumentAuthorizationService({
            checkPermission: async () => false,
            getCaseAuthorizationContext: async () => {
                caseLookupCalled = true;
                return caseContext();
            },
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => true
        });

        const decision = await service.authorizeCase({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: { caseId }
        }, "DOCUMENT_DOWNLOAD");

        assert.equal(decision.status, 403);
        assert.equal(caseLookupCalled, false);
    });

    it("hides missing, cross-tenant, and unrelated cases", async () => {
        for (const context of [
            null,
            caseContext({ organizationId: "66666666-6666-4666-8666-666666666666" }),
            caseContext()
        ]) {
            const service = createDocumentAuthorizationService({
                checkPermission: async () => true,
                getCaseAuthorizationContext: async () => context,
                getCurrentTeamIds: async () => [],
                checkRecordAccess: async () => context === null ||
                    context.organizationId !== tenantId ? true : false
            });
            const decision = await service.authorizeCase({
                user: { userId, tenantId },
                accessToken: "verified-token",
                params: { caseId }
            }, "DOCUMENT_READ");

            assert.equal(decision.status, 404);
        }
    });

    it("allows the case creator and assigned team member but hides it from an unrelated user", async () => {
        const creatorId = "55555555-5555-4555-8555-555555555555";
        const unrelatedTeamId = "88888888-8888-4888-8888-888888888888";
        const actors = [
            { userId: creatorId, token: "creator-token", teams: [], expected: true },
            { userId: "99999999-9999-4999-8999-999999999999", token: "team-token", teams: [teamId], expected: true },
            { userId, token: "unrelated-token", teams: [unrelatedTeamId], expected: false }
        ];

        for (const actor of actors) {
            const service = createDocumentAuthorizationService({
                checkPermission: async () => true,
                getCaseAuthorizationContext: async () => caseContext({
                    creatorUserId: creatorId,
                    assignedTeamIds: [teamId]
                }),
                getCurrentTeamIds: async () => actor.teams,
                checkRecordAccess: async ({ recordChain, teamIds, accessToken }) => {
                    assert.equal(recordChain[0].creatorUserId, creatorId);
                    assert.deepEqual(teamIds, actor.teams);
                    assert.equal(accessToken, actor.token);
                    return recordChain[0].creatorUserId === actor.userId ||
                        recordChain[0].assignedTeamIds.some((assignedTeamId) => teamIds.includes(assignedTeamId));
                }
            });

            const decision = await service.authorizeCase({
                user: { userId: actor.userId, tenantId },
                accessToken: actor.token,
                params: { caseId }
            }, "DOCUMENT_READ");

            assert.equal(decision.allowed, actor.expected);
            if (!actor.expected) {
                assert.equal(decision.status, 404);
            }
        }
    });

    it("checks Workflow ownership and parent-case visibility for runtime task associations", async () => {
        const checks = [];
        let parentCaseLookedUp = false;
        const service = createDocumentAuthorizationService({
            checkPermission: async ({ permission }) => {
                checks.push(permission);
                return true;
            },
            getDocumentResource: async () => ({
                resourceType: "workflow_task",
                resourceId: "77777777-7777-4777-8777-777777777777",
                organizationId: tenantId,
                caseId
            }),
            getCaseAuthorizationContext: async () => {
                parentCaseLookedUp = true;
                return caseContext();
            },
            getCurrentTeamIds: async () => [teamId],
            checkRecordAccess: async ({ permission, recordChain }) => {
                assert.equal(permission, "DOCUMENT_DOWNLOAD");
                assert.equal(recordChain[0].resourceId, caseId);
                return true;
            }
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_DOWNLOAD", "workflow_task", "77777777-7777-4777-8777-777777777777");

        assert.deepEqual(decision, { allowed: true });
        assert.deepEqual(checks, ["DOCUMENT_DOWNLOAD", "TASK_READ"]);
        assert.equal(parentCaseLookedUp, true);
    });

    it("requires organization administrator membership to add workflow attachments", async () => {
        let resourceLookup;
        let organizationAdmin = false;
        const workflowId = "77777777-7777-4777-8777-777777777777";
        const service = createDocumentAuthorizationService({
            checkPermission: async () => true,
            getDocumentResource: async (input) => {
                resourceLookup = input;
                return {
                    resourceType: "workflow",
                    resourceId: workflowId,
                    organizationId: tenantId,
                    caseId: null,
                    organizationAdmin
                };
            },
            getCaseAuthorizationContext: async () => null,
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "workflow", workflowId);

        assert.deepEqual(resourceLookup, {
            resourceType: "workflow",
            resourceId: workflowId,
            tenantId,
            userId
        });
        assert.equal(decision.status, 403);
        assert.equal(decision.code, "ORG_ADMIN_REQUIRED");

        organizationAdmin = true;
        const adminDecision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "workflow", workflowId);
        assert.deepEqual(adminDecision, { allowed: true });
    });

    it("allows only organization administrators to modify workflow template task attachments", async () => {
        let resourceLookup;
        let organizationAdmin = false;
        const workflowTaskId = "77777777-7777-4777-8777-777777777777";
        const service = createDocumentAuthorizationService({
            checkPermission: async ({ permission }) =>
                permission === "DOCUMENT_UPLOAD" || permission === "WORKFLOW_READ",
            getDocumentResource: async (input) => {
                resourceLookup = input;
                return {
                    resourceType: "workflow_task",
                    resourceId: workflowTaskId,
                    organizationId: tenantId,
                    caseId: null,
                    organizationAdmin
                };
            },
            getCaseAuthorizationContext: async () => null,
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });
        const req = {
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        };

        const deniedDecision = await service.authorizeResource(
            req,
            "DOCUMENT_UPLOAD",
            "workflow_task",
            workflowTaskId
        );
        assert.deepEqual(resourceLookup, {
            resourceType: "workflow_task",
            resourceId: workflowTaskId,
            tenantId,
            userId
        });
        assert.equal(deniedDecision.status, 403);
        assert.equal(deniedDecision.code, "ORG_ADMIN_REQUIRED");

        organizationAdmin = true;
        const adminDecision = await service.authorizeResource(
            req,
            "DOCUMENT_UPLOAD",
            "workflow_task",
            workflowTaskId
        );
        assert.deepEqual(adminDecision, { allowed: true });
    });

    it("keeps runtime workflow task uploads under their existing case authorization", async () => {
        const workflowTaskId = "77777777-7777-4777-8777-777777777777";
        const service = createDocumentAuthorizationService({
            checkPermission: async () => true,
            getDocumentResource: async () => ({
                resourceType: "workflow_task",
                resourceId: workflowTaskId,
                organizationId: tenantId,
                caseId
            }),
            getCaseAuthorizationContext: async () => caseContext(),
            getCurrentTeamIds: async () => [teamId],
            checkRecordAccess: async ({ permission, recordChain }) => {
                assert.equal(permission, "DOCUMENT_UPLOAD");
                assert.equal(recordChain[0].resourceId, caseId);
                return true;
            }
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "workflow_task", workflowTaskId);
        assert.deepEqual(decision, { allowed: true });
    });

    it("allows assigned case members to attach approval documents without approval or upload permissions", async () => {
        const approvalId = "77777777-7777-4777-8777-777777777777";
        const permissionChecks = [];
        let resourceLookup;
        const service = createDocumentAuthorizationService({
            checkPermission: async ({ permission }) => {
                permissionChecks.push(permission);
                return false;
            },
            getDocumentResource: async (input) => {
                resourceLookup = input;
                return {
                    resourceType: "approval",
                    resourceId: approvalId,
                    organizationId: tenantId,
                    caseId,
                    caseAssignee: true,
                    approvalSubmittable: true
                };
            },
            getCaseAuthorizationContext: async () => caseContext(),
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "approval", approvalId);

        assert.deepEqual(decision, { allowed: true });
        assert.deepEqual(resourceLookup, {
            resourceType: "approval",
            resourceId: approvalId,
            tenantId,
            userId,
            accessToken: "verified-token"
        });
        assert.deepEqual(permissionChecks, []);
    });

    it("denies approval document uploads when the actor is not assigned to the case", async () => {
        const service = createDocumentAuthorizationService({
            checkPermission: async ({ permission }) => permission === "APPROVAL_READ",
            getDocumentResource: async () => ({
                resourceType: "approval",
                resourceId: "77777777-7777-4777-8777-777777777777",
                organizationId: tenantId,
                caseId,
                caseAssignee: false,
                approvalSubmittable: true
            }),
            getCaseAuthorizationContext: async () => caseContext(),
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "approval", "77777777-7777-4777-8777-777777777777");

        assert.equal(decision.status, 403);
        assert.equal(decision.code, "APPROVAL_CASE_ASSIGNMENT_REQUIRED");
    });

    it("does not allow approval documents to be uploaded after the approval closes", async () => {
        const service = createDocumentAuthorizationService({
            checkPermission: async () => false,
            getDocumentResource: async () => ({
                resourceType: "approval",
                resourceId: "77777777-7777-4777-8777-777777777777",
                organizationId: tenantId,
                caseId,
                caseAssignee: true,
                approvalSubmittable: false
            }),
            getCaseAuthorizationContext: async () => caseContext(),
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_UPLOAD", "approval", "77777777-7777-4777-8777-777777777777");

        assert.equal(decision.status, 409);
        assert.equal(decision.code, "APPROVAL_NOT_PENDING");
    });

    it("allows a directly assigned task user to read and download task files without parent-case visibility", async () => {
        let parentCaseLookedUp = false;
        const service = createDocumentAuthorizationService({
            checkPermission: async () => true,
            getDocumentResource: async () => ({
                resourceType: "workflow_task",
                resourceId: "77777777-7777-4777-8777-777777777777",
                organizationId: tenantId,
                caseId,
                assigneeUserId: userId
            }),
            getCaseAuthorizationContext: async () => {
                parentCaseLookedUp = true;
                return caseContext();
            },
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => false
        });

        for (const permission of ["DOCUMENT_READ", "DOCUMENT_DOWNLOAD"]) {
            const decision = await service.authorizeResource({
                user: { userId, tenantId },
                accessToken: "verified-token",
                params: {}
            }, permission, "workflow_task", "77777777-7777-4777-8777-777777777777");
            assert.deepEqual(decision, { allowed: true });
        }
        assert.equal(parentCaseLookedUp, false);
    });

    it("rejects cross-tenant Workflow references before resolving their parent case", async () => {
        let parentCaseLookedUp = false;
        const service = createDocumentAuthorizationService({
            checkPermission: async () => true,
            getDocumentResource: async () => ({
                resourceType: "approval",
                resourceId: "77777777-7777-4777-8777-777777777777",
                organizationId: "66666666-6666-4666-8666-666666666666",
                caseId
            }),
            getCaseAuthorizationContext: async () => {
                parentCaseLookedUp = true;
                return caseContext();
            },
            getCurrentTeamIds: async () => [],
            checkRecordAccess: async () => true
        });

        const decision = await service.authorizeResource({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: {}
        }, "DOCUMENT_READ", "approval", "77777777-7777-4777-8777-777777777777");

        assert.equal(decision.status, 404);
        assert.equal(parentCaseLookedUp, false);
    });

    it("never looks up a document or creates a signed URL after a record denial", async () => {
        let documentLookupCalled = false;
        let signedUrlCalled = false;
        const controller = createDocumentsController({
            env: { enforceScanGate: false },
            authorization: {
                authorizeDocumentPermission: async () => ({ allowed: true }),
                authorizeResource: async () => ({
                    allowed: false,
                    status: 404,
                    code: "CASE_NOT_FOUND",
                    message: "Case not found"
                })
            },
            documents: {
                getDocumentById: async () => {
                    documentLookupCalled = true;
                    return { storage_key: "secret", filename: "report.pdf" };
                }
            },
            idempotency: {},
            storage: {
                getPresignedDownloadUrl: async () => {
                    signedUrlCalled = true;
                    return "https://signed.example/document";
                }
            }
        });
        const response = {
            statusCode: 200,
            body: undefined,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(body) {
                this.body = body;
                return this;
            },
            redirect() {
                throw new Error("Unauthorized download attempted a redirect");
            }
        };

        await controller.downloadDocument({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: { caseId, documentId: "77777777-7777-4777-8777-777777777777" },
            path: "/documents/id/download"
        }, response);

        assert.equal(response.statusCode, 404);
        assert.equal(documentLookupCalled, false);
        assert.equal(signedUrlCalled, false);
    });

    it("creates a signed URL only after the parent record check succeeds", async () => {
        let authorizedPermission;
        let redirectUrl;
        const controller = createDocumentsController({
            env: { enforceScanGate: true },
            authorization: {
                authorizeDocumentPermission: async () => ({ allowed: true }),
                authorizeResource: async (req, permission) => {
                    authorizedPermission = permission;
                    return { allowed: true };
                },
                authorizeDocument: async () => ({ allowed: true, associations: [] })
            },
            documents: {
                getDocumentByAssociation: async () => ({
                    storage_key: "private/document",
                    filename: "report.pdf",
                    scan_status: "CLEAN"
                }),
                listAssociations: async () => [{
                    resource_type: "case",
                    resource_id: caseId
                }]
            },
            idempotency: {},
            storage: {
                getPresignedDownloadUrl: async () => "https://storage.example/signed",
            }
        });
        const response = {
            redirect(status, url) {
                assert.equal(status, 302);
                redirectUrl = url;
            },
            status() {
                throw new Error("Authorized download unexpectedly failed");
            },
            json() {
                throw new Error("Authorized download unexpectedly failed");
            }
        };

        await controller.downloadDocument({
            user: { userId, tenantId },
            accessToken: "verified-token",
            params: { caseId, documentId: "77777777-7777-4777-8777-777777777777" },
            path: "/documents/id/download"
        }, response);

        assert.equal(authorizedPermission, "DOCUMENT_DOWNLOAD");
        assert.equal(redirectUrl, "https://storage.example/signed");
    });
});
