require("./testEnv");

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createDocumentsController } = require("../src/controllers/documentsController");
const { parseAssociation, parseLibraryQuery } = require("../src/services/documentValidation");

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const caseId = "33333333-3333-4333-8333-333333333333";
const documentId = "44444444-4444-4444-8444-444444444444";
const associationId = "55555555-5555-4555-8555-555555555555";

function response() {
    return {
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
        redirect(status, url) {
            this.statusCode = status;
            this.url = url;
            return this;
        },
        end() {
            this.ended = true;
            return this;
        }
    };
}

function request({ params = {}, body = {}, query = {}, file, headers = {} } = {}) {
    return {
        user: { userId, tenantId },
        accessToken: "caller-token",
        params,
        body,
        query,
        file,
        path: "/api/v1/documents",
        header(name) {
            return headers[name] || headers[name.toLowerCase()];
        }
    };
}

function allowedAuthorization(overrides = {}) {
    return {
        async authorizeDocumentPermission() {
            return { allowed: true };
        },
        async authorizeResource() {
            return { allowed: true };
        },
        async authorizeDocument(req, permission, associations, requiredAssociation) {
            const visible = associations.filter((association) =>
                !requiredAssociation ||
                (association.resource_type === requiredAssociation.resourceType &&
                    association.resource_id === requiredAssociation.resourceId)
            );
            return visible.length
                ? { allowed: true, associations: visible }
                : { allowed: false, status: 404, code: "DOCUMENT_NOT_FOUND", message: "Document not found" };
        },
        ...overrides
    };
}

function documentService(overrides = {}) {
    return {
        computeChecksum: () => "a".repeat(64),
        async uploadDocument(input) {
            this.lastUpload = input;
            return { responseBody: { id: documentId } };
        },
        async getDocumentById() {
            return { id: documentId, archived_at: null };
        },
        async getDocumentByAssociation() {
            return {
                id: documentId,
                organization_id: tenantId,
                case_id: caseId,
                storage_key: "private/document",
                filename: "file.pdf",
                scan_status: "CLEAN",
                archived_at: null
            };
        },
        async listAssociations() {
            return [{
                id: associationId,
                resource_type: "case",
                resource_id: caseId,
                created_by: userId,
                description: null
            }];
        },
        async addAssociation() {
            return { id: associationId, resource_type: "case", resource_id: caseId };
        },
        async unlinkAssociation() {
            this.unlinked = true;
            return true;
        },
        toResponse: (document, associations) => ({ id: document.id, associations }),
        toVersionResponse: (version) => version,
        ...overrides
    };
}

function createController({ authorization, documents, storage, env = {} } = {}) {
    return createDocumentsController({
        env: {
            maxUploadBytes: 1024,
            blockedMimeTypes: [],
            enforceScanGate: true,
            ...env
        },
        authorization: authorization || allowedAuthorization(),
        documents: documents || documentService(),
        storage: storage || {
            async getPresignedDownloadUrl() {
                return "https://storage.example/presigned";
            }
        }
    });
}

describe("generic document associations", () => {
    it("accepts each supported association type and requires paired library filters", () => {
        for (const resourceType of ["document", "case", "case_task", "workflow_task", "workflow", "approval"]) {
            assert.equal(parseAssociation({ resourceType, resourceId: caseId }).success, true);
        }
        assert.equal(parseAssociation({ resourceType: "comment", resourceId: caseId }).success, false);
        assert.equal(parseLibraryQuery({ resourceType: "case" }).success, false);
        assert.equal(parseLibraryQuery({ resourceType: "case", resourceId: caseId }).success, true);
        assert.equal(parseLibraryQuery({ scanStatus: "PENDING" }).success, true);
        assert.equal(parseLibraryQuery({ scanStatus: "UNKNOWN" }).success, false);
    });

    it("summarizes only documents with caller-visible associations", async () => {
        const hiddenCaseId = "66666666-6666-4666-8666-666666666666";
        const controller = createController({
            authorization: allowedAuthorization({
                async authorizeResource(_req, _permission, _resourceType, resourceId) {
                    return { allowed: resourceId !== hiddenCaseId };
                }
            }),
            documents: documentService({
                async listLibraryBatch() {
                    return [
                        {
                            document: { id: documentId, created_at: new Date(), scan_status: "PENDING" },
                            associations: [{ resource_type: "case", resource_id: caseId }]
                        },
                        {
                            document: { id: "77777777-7777-4777-8777-777777777777", created_at: new Date(), scan_status: "INFECTED" },
                            associations: [{ resource_type: "case", resource_id: hiddenCaseId }]
                        }
                    ];
                }
            })
        });

        const res = response();
        await controller.getDashboardSummary(request(), res);
        assert.deepEqual(res.body, {
            total: 1,
            byScanStatus: { pending: 1, scanning: 0, clean: 0, infected: 0, failed: 0 }
        });
    });

    it("uploads documents to every supported association context with an idempotency fingerprint", async () => {
        const document = documentService({
            async getDocumentById(id, targetId) {
                assert.equal(id, tenantId);
                assert.equal(targetId, documentId);
                return { id: documentId, archived_at: null };
            },
            async listAssociations() {
                return [{ resource_type: "case", resource_id: caseId }];
            }
        });
        const controller = createController({ documents: document });
        const contexts = [
            { resourceType: "case", resourceId: caseId },
            { resourceType: "case_task", resourceId: caseId },
            { resourceType: "workflow_task", resourceId: caseId },
            { resourceType: "workflow", resourceId: caseId },
            { resourceType: "approval", resourceId: caseId },
            { resourceType: "document", resourceId: documentId }
        ];
        for (const association of contexts) {
            const res = response();
            await controller.uploadDocument(request({
                body: association,
                file: {
                    buffer: Buffer.from("document bytes"),
                    size: 14,
                    originalname: "file.pdf",
                    mimetype: "application/pdf"
                },
                headers: { "Idempotency-Key": `upload-${association.resourceType}` }
            }), res);
            assert.equal(res.statusCode, 201);
            assert.equal(document.lastUpload.association.resourceType, association.resourceType);
            assert.equal(document.lastUpload.idempotencyKey, `upload-${association.resourceType}`);
            assert.equal(document.lastUpload.fingerprint.length, 64);
        }
    });

    it("rejects cross-tenant association targets before uploading bytes", async () => {
        let uploaded = false;
        const controller = createController({
            authorization: allowedAuthorization({
                async authorizeResource() {
                    return {
                        allowed: false,
                        status: 404,
                        code: "DOCUMENT_RESOURCE_NOT_FOUND",
                        message: "Document resource not found"
                    };
                }
            }),
            documents: documentService({
                async uploadDocument() {
                    uploaded = true;
                }
            })
        });
        const res = response();
        await controller.uploadDocument(request({
            body: { resourceType: "workflow_task", resourceId: caseId },
            file: {
                buffer: Buffer.from("private"),
                size: 7,
                originalname: "file.pdf",
                mimetype: "application/pdf"
            },
            headers: { "Idempotency-Key": "cross-tenant" }
        }), res);

        assert.equal(res.statusCode, 404);
        assert.equal(uploaded, false);
    });

    it("checks upload permission before looking up a document association target", async () => {
        let targetLookupCalled = false;
        const controller = createController({
            authorization: allowedAuthorization({
                async authorizeDocumentPermission() {
                    return {
                        allowed: false,
                        status: 403,
                        code: "DOCUMENT_FORBIDDEN",
                        message: "Caller lacks permission"
                    };
                }
            }),
            documents: documentService({
                async getDocumentById() {
                    targetLookupCalled = true;
                    return { id: documentId };
                }
            })
        });
        const res = response();
        await controller.uploadDocument(request({
            body: { resourceType: "document", resourceId: documentId },
            file: {
                buffer: Buffer.from("private"),
                size: 7,
                originalname: "file.pdf",
                mimetype: "application/pdf"
            },
            headers: { "Idempotency-Key": "missing-upload-permission" }
        }), res);

        assert.equal(res.statusCode, 403);
        assert.equal(targetLookupCalled, false);
    });

    it("filters the library by visible associations before calculating its page totals", async () => {
        const hiddenDocumentId = "77777777-7777-4777-8777-777777777777";
        const visibleDocumentId = "88888888-8888-4888-8888-888888888888";
        const document = documentService({
            async listLibraryBatch(input) {
                assert.equal(input.resourceType, "case");
                assert.equal(input.resourceId, caseId);
                return [
                    {
                        document: { id: visibleDocumentId, created_at: new Date() },
                        associations: [{ resource_type: "case", resource_id: caseId }]
                    },
                    {
                        document: { id: hiddenDocumentId, created_at: new Date() },
                        associations: [{
                            resource_type: "case",
                            resource_id: "99999999-9999-4999-8999-999999999999"
                        }]
                    }
                ];
            },
            toResponse: (item, associations) => ({ id: item.id, associations })
        });
        const controller = createController({
            documents: document,
            authorization: allowedAuthorization({
                async authorizeResource(req, permission, resourceType, resourceId) {
                    return resourceId === caseId
                        ? { allowed: true }
                        : { allowed: false, status: 404, code: "CASE_NOT_FOUND", message: "Case not found" };
                }
            })
        });
        const res = response();
        await controller.listDocuments(request({
            query: { resourceType: "case", resourceId: caseId, page: "0", size: "20" }
        }), res);

        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body.content.map((item) => item.id), [visibleDocumentId]);
        assert.equal(res.body.totalElements, 1);
        assert.equal(res.body.totalPages, 1);
    });

    it("unlinks only one association and never removes shared storage", async () => {
        let storageDeleteCalled = false;
        const documents = documentService({
            async listAssociations() {
                return [
                    { id: associationId, resource_type: "case", resource_id: caseId, created_by: userId },
                    { id: "66666666-6666-4666-8666-666666666666", resource_type: "workflow_task", resource_id: caseId }
                ];
            }
        });
        const controller = createController({
            documents,
            storage: {
                async deleteObject() {
                    storageDeleteCalled = true;
                }
            }
        });
        const res = response();
        await controller.unlinkAssociation(request({
            params: { documentId, associationId }
        }), res);

        assert.equal(res.statusCode, 204);
        assert.equal(documents.unlinked, true);
        assert.equal(storageDeleteCalled, false);
    });

    it("does not let another user remove an association they did not add", async () => {
        let unlinkCalled = false;
        const controller = createController({
            documents: documentService({
                async listAssociations() {
                    return [{
                        id: associationId,
                        resource_type: "case",
                        resource_id: caseId,
                        created_by: userId
                    }];
                },
                async unlinkAssociation() {
                    unlinkCalled = true;
                    return true;
                }
            })
        });
        const req = request({ params: { documentId, associationId } });
        req.user.userId = "66666666-6666-4666-8666-666666666666";
        const res = response();

        await controller.unlinkAssociation(req, res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.body.code, "DOCUMENT_ASSOCIATION_FORBIDDEN");
        assert.equal(unlinkCalled, false);
    });

    it("blocks archived document downloads before generating a signed URL", async () => {
        let signedUrlCalled = false;
        const controller = createController({
            documents: documentService({
                async getDocumentById() {
                    return {
                        id: documentId,
                        storage_key: "private/document",
                        filename: "file.pdf",
                        scan_status: "CLEAN",
                        archived_at: new Date()
                    };
                },
                async listAssociations() {
                    return [{ resource_type: "case", resource_id: caseId }];
                }
            }),
            storage: {
                async getPresignedDownloadUrl() {
                    signedUrlCalled = true;
                    return "https://storage.example/presigned";
                }
            }
        });
        const res = response();
        await controller.downloadDocument(request({ params: { documentId } }), res);

        assert.equal(res.statusCode, 410);
        assert.equal(res.body.code, "DOCUMENT_ARCHIVED");
        assert.equal(signedUrlCalled, false);
    });

    it("blocks pending and infected downloads even when scan gating is disabled in config", async () => {
        for (const [scanStatus, expectedCode] of [
            ["PENDING", "DOCUMENT_SCAN_PENDING"],
            ["SCANNING", "DOCUMENT_SCAN_PENDING"],
            ["INFECTED", "DOCUMENT_SCAN_INFECTED"],
            ["FAILED", "DOCUMENT_SCAN_FAILED"]
        ]) {
            let signedUrlCalled = false;
            const controller = createController({
                env: { enforceScanGate: false },
                documents: documentService({
                    async getDocumentById() {
                        return {
                            id: documentId,
                            storage_key: "private/document",
                            filename: "file.pdf",
                            scan_status: scanStatus,
                            archived_at: null
                        };
                    },
                    async listAssociations() {
                        return [{ resource_type: "case", resource_id: caseId }];
                    }
                }),
                storage: {
                    async getPresignedDownloadUrl() {
                        signedUrlCalled = true;
                        return "https://storage.example/presigned";
                    }
                }
            });
            const res = response();
            await controller.downloadDocument(request({ params: { documentId } }), res);

            assert.equal(res.statusCode, 403);
            assert.equal(res.body.code, expectedCode);
            assert.equal(signedUrlCalled, false);
        }
    });

    it("gates version downloads on that version's scan status", async () => {
        let signedUrlCalled = false;
        const controller = createController({
            documents: documentService({
                async getDocumentById() {
                    return {
                        id: documentId,
                        storage_key: "private/current-version",
                        filename: "current.pdf",
                        scan_status: "CLEAN",
                        archived_at: null
                    };
                },
                async listAssociations() {
                    return [{ resource_type: "case", resource_id: caseId }];
                },
                async getVersionByNumber() {
                    return {
                        storage_key: "private/infected-version",
                        filename: "old.pdf",
                        scan_status: "INFECTED"
                    };
                }
            }),
            storage: {
                async getPresignedDownloadUrl() {
                    signedUrlCalled = true;
                    return "https://storage.example/presigned";
                }
            }
        });
        const res = response();
        await controller.downloadVersion(request({
            params: { documentId, versionNumber: "1" }
        }), res);

        assert.equal(res.statusCode, 403);
        assert.equal(res.body.code, "DOCUMENT_SCAN_INFECTED");
        assert.equal(signedUrlCalled, false);
    });

    it("previews clean documents with inline disposition", async () => {
        let disposition;
        const controller = createController({
            storage: {
                async getPresignedDownloadUrl(key, filename, mode) {
                    disposition = mode;
                    return "https://storage.example/preview";
                }
            }
        });
        const res = response();
        await controller.previewDocument(request({
            params: { caseId, documentId }
        }), res);

        assert.equal(res.statusCode, 302);
        assert.equal(res.url, "https://storage.example/preview");
        assert.equal(disposition, "inline");
    });
});
