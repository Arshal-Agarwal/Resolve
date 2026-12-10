const crypto = require("node:crypto");
const env = require("../config/env");
const authorizationService = require("../services/documentAuthorizationService");
const documentsService = require("../services/documentsService");
const s3Client = require("../services/s3Client");
const documentValidation = require("../services/documentValidation");
const { AppError } = require("../errors/AppError");

function createDocumentsController({
    env: serviceEnv,
    authorization,
    documents,
    storage
}) {
    function sendDecisionError(req, res, decision) {
        return res.status(decision.status).json({
            status: decision.status,
            code: decision.code,
            message: decision.message,
            path: req.path
        });
    }

    function validationError(req, res, field, code, message, status = 400) {
        return res.status(status).json({
            status,
            code: status === 413 ? "DOCUMENT_FILE_TOO_LARGE" : "DOCUMENT_VALIDATION_ERROR",
            message: "Request validation failed",
            path: req.path,
            errors: [{ field, code, message }]
        });
    }

    function validateFile(req, res) {
        const file = req.file;
        if (!file) {
            validationError(req, res, "file", "REQUIRED", "file is required");
            return false;
        }
        if (!Buffer.isBuffer(file.buffer) || !Number.isSafeInteger(file.size) ||
            file.size < 0 || file.size !== file.buffer.length) {
            validationError(req, res, "file", "INVALID", "file bytes and size are invalid");
            return false;
        }
        if (file.size > serviceEnv.maxUploadBytes) {
            validationError(req, res, "file", "FILE_TOO_LARGE", "file exceeds the maximum upload size", 413);
            return false;
        }
        if (serviceEnv.blockedMimeTypes.includes(file.mimetype)) {
            validationError(req, res, "mimeType", "MIME_TYPE_BLOCKED", "this file type is not permitted");
            return false;
        }
        if (typeof file.originalname !== "string" ||
            file.originalname.length === 0 || file.originalname.length > 255) {
            validationError(req, res, "filename", "INVALID", "filename must contain between 1 and 255 characters");
            return false;
        }
        if (typeof file.mimetype !== "string" || file.mimetype.length === 0 || file.mimetype.length > 100) {
            validationError(req, res, "mimeType", "INVALID", "mimeType must contain between 1 and 100 characters");
            return false;
        }
        return true;
    }

    function getIdempotencyKey(req, res) {
        const key = req.header("Idempotency-Key");
        if (typeof key === "string" && key.trim() && key.length <= 255) {
            return key.trim();
        }
        validationError(req, res, "Idempotency-Key", "REQUIRED", "a valid Idempotency-Key header is required");
        return null;
    }

    function parseAssociation(req, res, input) {
        const parsed = documentValidation.parseAssociation(input);
        if (parsed.success) return parsed.data;
        const issue = parsed.error.issues[0];
        validationError(req, res, issue.path.join(".") || "association", "INVALID", issue.message);
        return null;
    }

    function makeFingerprint(value) {
        return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
    }

    async function authorizeAssociationResource(req, permission, association) {
        if (association.resource_type !== "document") {
            return authorization.authorizeResource(
                req,
                permission,
                association.resource_type,
                association.resource_id
            );
        }

        const target = await documents.getDocumentById(req.user.tenantId, association.resource_id);
        if (!target || target.archived_at) {
            return {
                allowed: false,
                status: 404,
                code: "DOCUMENT_RESOURCE_NOT_FOUND",
                message: "Associated document not found"
            };
        }
        const targetAssociations = await documents.listAssociations(req.user.tenantId, target.id);
        return authorization.authorizeDocument(
            req,
            "DOCUMENT_READ",
            targetAssociations.filter((item) => item.resource_type !== "document")
        );
    }

    async function getAuthorizedDocument(req, res, permission) {
        const { tenantId } = req.user;
        const { caseId, documentId } = req.params;
        const permissionDecision = await authorization.authorizeDocumentPermission(req, permission);
        if (!permissionDecision.allowed) {
            sendDecisionError(req, res, permissionDecision);
            return null;
        }

        let requiredAssociation = null;
        if (caseId) {
            const caseDecision = await authorization.authorizeResource(req, permission, "case", caseId);
            if (!caseDecision.allowed) {
                sendDecisionError(req, res, caseDecision);
                return null;
            }
            requiredAssociation = { resourceType: "case", resourceId: caseId };
        }

        const document = caseId
            ? await documents.getDocumentByAssociation(tenantId, "case", caseId, documentId)
            : await documents.getDocumentById(tenantId, documentId);
        if (!document) {
            res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
            return null;
        }

        const associations = await documents.listAssociations(tenantId, documentId);
        const decision = await authorization.authorizeDocument(
            req,
            permission,
            associations,
            requiredAssociation,
            true
        );
        if (!decision.allowed) {
            sendDecisionError(req, res, decision);
            return null;
        }
        return { document, associations: decision.associations };
    }

    async function authorizeRequestedAssociation(req, permission, association) {
        if (association.resourceType !== "document") {
            return authorization.authorizeResource(
                req,
                permission,
                association.resourceType,
                association.resourceId
            );
        }
        const permissionDecision = await authorization.authorizeDocumentPermission(req, permission);
        if (!permissionDecision.allowed) return permissionDecision;
        const target = await documents.getDocumentById(req.user.tenantId, association.resourceId);
        if (!target || target.archived_at) {
            return {
                allowed: false,
                status: 404,
                code: "DOCUMENT_RESOURCE_NOT_FOUND",
                message: "Associated document not found"
            };
        }
        const targetAssociations = await documents.listAssociations(req.user.tenantId, target.id);
        return authorization.authorizeDocument(
            req,
            "DOCUMENT_READ",
            targetAssociations.filter((item) => item.resource_type !== "document")
        );
    }

    async function uploadDocument(req, res) {
        const { tenantId, userId } = req.user;
        if (!validateFile(req, res)) return;
        const association = req.params.caseId
            ? { resourceType: "case", resourceId: req.params.caseId }
            : parseAssociation(req, res, {
                resourceType: req.body.resourceType,
                resourceId: req.body.resourceId,
                ...(req.body.description !== undefined ? { description: req.body.description } : {})
            });
        if (!association) return;

        const associationDecision = await authorizeRequestedAssociation(req, "DOCUMENT_UPLOAD", association);
        if (!associationDecision.allowed) {
            sendDecisionError(req, res, associationDecision);
            return;
        }
        const idempotencyKey = getIdempotencyKey(req, res);
        if (!idempotencyKey) return;

        const checksum = documents.computeChecksum(req.file.buffer);
        const fingerprint = makeFingerprint({
            tenantId,
            userId,
            association,
            checksum,
            filename: req.file.originalname,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size
        });
        const outcome = await documents.uploadDocument({
            tenantId,
            userId,
            file: req.file,
            checksum,
            association,
            idempotencyKey,
            fingerprint
        });
        return res.status(201).json(outcome.responseBody || outcome.document);
    }

    async function listDocuments(req, res) {
        const query = documentValidation.parseLibraryQuery(req.query);
        if (!query.success) {
            const issue = query.error.issues[0];
            validationError(req, res, issue.path.join(".") || "query", "INVALID", issue.message);
            return;
        }
        const { page, size, q, scanStatus, includeArchived } = query.data;
        const resourceType = req.params.caseId ? "case" : query.data.resourceType;
        const resourceId = req.params.caseId ? req.params.caseId : query.data.resourceId;
        const permissionDecision = await authorization.authorizeDocumentPermission(req, "DOCUMENT_READ");
        if (!permissionDecision.allowed) {
            sendDecisionError(req, res, permissionDecision);
            return;
        }
        if (includeArchived) {
            const managePermission = await authorization.authorizeDocumentPermission(req, "DOCUMENT_DELETE");
            if (!managePermission.allowed) {
                sendDecisionError(req, res, managePermission);
                return;
            }
        }

        const start = page * size;
        let authorizedCount = 0;
        const content = [];
        let cursor = null;
        let batch;
        do {
            batch = await documents.listLibraryBatch({
                tenantId: req.user.tenantId,
                afterCreatedAt: cursor && cursor.createdAt,
                afterId: cursor && cursor.id,
                size: 100,
                resourceType,
                resourceId,
                query: q,
                scanStatus,
                includeArchived
            });
            for (const candidate of batch) {
                const visibleAssociations = [];
                for (const association of candidate.associations) {
                    if (resourceType &&
                        (association.resource_type !== resourceType ||
                            association.resource_id.toLowerCase() !== resourceId.toLowerCase())) {
                        continue;
                    }
                    const decision = await authorizeAssociationResource(req, "DOCUMENT_READ", association);
                    if (decision.allowed) visibleAssociations.push(association);
                }
                if (!visibleAssociations.length) continue;
                if (authorizedCount >= start && content.length < size) {
                    content.push(documents.toResponse(candidate.document, visibleAssociations));
                }
                authorizedCount += 1;
            }
            if (batch.length) {
                const last = batch[batch.length - 1].document;
                cursor = { createdAt: last.created_at, id: last.id };
            }
        } while (batch.length === 100);

        return res.status(200).json({
            content,
            page,
            size,
            totalElements: authorizedCount,
            totalPages: Math.ceil(authorizedCount / size)
        });
    }

    async function getDashboardSummary(req, res) {
        const permissionDecision = await authorization.authorizeDocumentPermission(req, "DOCUMENT_READ");
        if (!permissionDecision.allowed) {
            sendDecisionError(req, res, permissionDecision);
            return;
        }

        const summary = {
            total: 0,
            byScanStatus: { pending: 0, scanning: 0, clean: 0, infected: 0, failed: 0 }
        };
        let cursor = null;
        let batch;
        do {
            batch = await documents.listLibraryBatch({
                tenantId: req.user.tenantId,
                afterCreatedAt: cursor && cursor.createdAt,
                afterId: cursor && cursor.id,
                size: 100,
                includeArchived: false
            });
            for (const candidate of batch) {
                let visible = false;
                for (const association of candidate.associations) {
                    const decision = await authorizeAssociationResource(req, "DOCUMENT_READ", association);
                    if (decision.allowed) {
                        visible = true;
                        break;
                    }
                }
                if (!visible) continue;
                const status = candidate.document.scan_status.toLowerCase();
                if (!Object.hasOwn(summary.byScanStatus, status)) {
                    throw new AppError(502, "DOCUMENT_SCAN_STATUS_INVALID", "Document scan state is invalid");
                }
                summary.total += 1;
                summary.byScanStatus[status] += 1;
            }
            if (batch.length) {
                const last = batch[batch.length - 1].document;
                cursor = { createdAt: last.created_at, id: last.id };
            }
        } while (batch.length === 100);

        return res.status(200).json(summary);
    }

    async function getDocument(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_READ");
        if (!result) return;
        return res.status(200).json(documents.toResponse(result.document, result.associations));
    }

    async function listAssociations(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_READ");
        if (!result) return;
        return res.status(200).json({
            content: result.associations.map((association) => ({
                id: association.id,
                resourceType: association.resource_type,
                resourceId: association.resource_id,
                description: association.description,
                createdBy: association.created_by,
                createdAt: association.created_at
            }))
        });
    }

    async function addAssociation(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_UPLOAD");
        if (!result) return;
        if (result.document.archived_at) {
            throw new AppError(410, "DOCUMENT_ARCHIVED", "Archived documents cannot receive associations");
        }
        const association = parseAssociation(req, res, req.body);
        if (!association) return;
        const decision = await authorizeRequestedAssociation(req, "DOCUMENT_UPLOAD", association);
        if (!decision.allowed) {
            sendDecisionError(req, res, decision);
            return;
        }
        const saved = await documents.addAssociation({
            tenantId: req.user.tenantId,
            documentId: result.document.id,
            userId: req.user.userId,
            association
        });
        return res.status(201).json({
            id: saved.id,
            resourceType: saved.resource_type,
            resourceId: saved.resource_id,
            description: saved.description,
            createdBy: saved.created_by,
            createdAt: saved.created_at
        });
    }

    async function unlinkAssociation(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_DELETE");
        if (!result) return;
        const association = result.associations.find((item) => item.id === req.params.associationId);
        if (!association) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_ASSOCIATION_NOT_FOUND",
                message: "Document association not found",
                path: req.path
            });
        }
        if (association.created_by !== req.user.userId) {
            return res.status(403).json({
                status: 403,
                code: "DOCUMENT_ASSOCIATION_FORBIDDEN",
                message: "Only the user who added this document association can remove it",
                path: req.path
            });
        }
        const decision = await authorizeAssociationResource(req, "DOCUMENT_DELETE", association);
        if (!decision.allowed) {
            sendDecisionError(req, res, decision);
            return;
        }
        const removed = await documents.unlinkAssociation({
            tenantId: req.user.tenantId,
            documentId: result.document.id,
            associationId: association.id
        });
        if (!removed) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_ASSOCIATION_NOT_FOUND",
                message: "Document association not found",
                path: req.path
            });
        }
        return res.status(204).end();
    }

    async function archiveDocument(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_DELETE");
        if (!result) return;
        const archived = await documents.archiveDocument({
            tenantId: req.user.tenantId,
            userId: req.user.userId,
            documentId: result.document.id
        });
        if (!archived) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }
        return res.status(200).json(documents.toResponse(archived, result.associations));
    }

    function rejectArchived(req, res, document) {
        if (!document.archived_at) return false;
        res.status(410).json({
            status: 410,
            code: "DOCUMENT_ARCHIVED",
            message: "Archived documents cannot be downloaded",
            path: req.path
        });
        return true;
    }

    function rejectUnscanned(req, res, document) {
        if (document.scan_status === "CLEAN") return false;
        const code = {
            PENDING: "DOCUMENT_SCAN_PENDING",
            SCANNING: "DOCUMENT_SCAN_PENDING",
            INFECTED: "DOCUMENT_SCAN_INFECTED",
            FAILED: "DOCUMENT_SCAN_FAILED"
        }[document.scan_status] || "DOCUMENT_SCAN_PENDING";
        res.status(403).json({
            status: 403,
            code,
            message: `Document scan status is ${document.scan_status}, not CLEAN`,
            path: req.path
        });
        return true;
    }

    async function downloadDocument(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_DOWNLOAD");
        if (!result) return;
        if (rejectArchived(req, res, result.document) || rejectUnscanned(req, res, result.document)) return;
        const url = await storage.getPresignedDownloadUrl(result.document.storage_key, result.document.filename);
        return res.redirect(302, url);
    }

    async function previewDocument(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_DOWNLOAD");
        if (!result) return;
        if (rejectArchived(req, res, result.document) || rejectUnscanned(req, res, result.document)) return;
        const url = await storage.getPresignedDownloadUrl(
            result.document.storage_key,
            result.document.filename,
            "inline"
        );
        return res.redirect(302, url);
    }

    async function uploadVersion(req, res) {
        if (!validateFile(req, res)) return;
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_UPLOAD");
        if (!result) return;
        if (result.document.archived_at) {
            throw new AppError(410, "DOCUMENT_ARCHIVED", "Archived documents cannot receive new versions");
        }
        const idempotencyKey = getIdempotencyKey(req, res);
        if (!idempotencyKey) return;
        const checksum = documents.computeChecksum(req.file.buffer);
        const fingerprint = makeFingerprint({
            tenantId: req.user.tenantId,
            userId: req.user.userId,
            documentId: result.document.id,
            checksum,
            filename: req.file.originalname,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size
        });
        const outcome = await documents.uploadNewVersion({
            tenantId: req.user.tenantId,
            userId: req.user.userId,
            documentId: result.document.id,
            file: req.file,
            checksum,
            idempotencyKey,
            fingerprint
        });
        return res.status(201).json(outcome.responseBody || outcome.document);
    }

    async function listVersions(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_READ");
        if (!result) return;
        const versions = await documents.listVersions(req.user.tenantId, result.document.id);
        return res.status(200).json({ content: versions.map(documents.toVersionResponse) });
    }

    async function downloadVersion(req, res) {
        const result = await getAuthorizedDocument(req, res, "DOCUMENT_DOWNLOAD");
        if (!result) return;
        if (rejectArchived(req, res, result.document)) return;
        const version = await documents.getVersionByNumber(
            req.user.tenantId,
            result.document.id,
            Number(req.params.versionNumber)
        );
        if (!version) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_VERSION_NOT_FOUND",
                message: "Document version not found",
                path: req.path
            });
        }
        if (rejectUnscanned(req, res, version)) return;
        const url = await storage.getPresignedDownloadUrl(version.storage_key, version.filename);
        return res.redirect(302, url);
    }

    return {
        uploadDocument,
        listDocuments,
        getDashboardSummary,
        getDocument,
        listAssociations,
        addAssociation,
        unlinkAssociation,
        archiveDocument,
        downloadDocument,
        previewDocument,
        uploadVersion,
        listVersions,
        downloadVersion
    };
}

const controller = createDocumentsController({
    env,
    authorization: authorizationService,
    documents: documentsService,
    storage: s3Client
});

module.exports = { ...controller, createDocumentsController };
