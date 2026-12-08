const env = require("../config/env");
const authorizationService = require("../services/documentAuthorizationService");
const documentsService = require("../services/documentsService");
const idempotencyService = require("../services/idempotencyService");
const s3Client = require("../services/s3Client");

function createDocumentsController({
    env: serviceEnv,
    authorization,
    documents,
    idempotency,
    storage
}) {
    async function authorizeCase(req, res, permission) {
        const decision = await authorization.authorizeCase(req, permission);
        if (decision.allowed) {
            return true;
        }
        res.status(decision.status).json({
            status: decision.status,
            code: decision.code,
            message: decision.message,
            path: req.path
        });
        return false;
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
        if (file.size > serviceEnv.maxUploadBytes) {
            validationError(req, res, "file", "FILE_TOO_LARGE", "file exceeds the maximum upload size");
            return false;
        }
        if (serviceEnv.blockedMimeTypes.includes(file.mimetype)) {
            validationError(req, res, "mimeType", "MIME_TYPE_BLOCKED", "this file type is not permitted");
            return false;
        }
        return true;
    }

    function validateIdempotencyKey(req, res) {
        if (req.header("Idempotency-Key")) {
            return req.header("Idempotency-Key");
        }
        validationError(req, res, "Idempotency-Key", "REQUIRED", "Idempotency-Key header is required");
        return null;
    }

    async function replayIdempotentRequest(req, res, key, fingerprint) {
        const existing = await idempotency.findRecord(key);
        if (!existing) {
            return false;
        }
        if (existing.request_fingerprint !== fingerprint) {
            res.status(409).json({
                status: 409,
                code: "IDEMPOTENCY_KEY_REUSED",
                message: "Idempotency-Key was already used with a different request",
                path: req.path
            });
            return true;
        }
        res.status(existing.status_code).json(existing.response_body);
        return true;
    }

    async function uploadDocument(req, res) {
        const { tenantId, userId } = req.user;
        const { caseId } = req.params;
        if (!validateFile(req, res)) {
            return;
        }

        const idempotencyKey = validateIdempotencyKey(req, res);
        if (!idempotencyKey) {
            return;
        }
        if (!await authorizeCase(req, res, "DOCUMENT_UPLOAD")) {
            return;
        }

        const checksum = documents.computeChecksum(req.file.buffer);
        const fingerprint = `${tenantId}|${userId}|${caseId}|${checksum}|${req.body.description || ""}`;
        if (await replayIdempotentRequest(req, res, idempotencyKey, fingerprint)) {
            return;
        }

        const document = await documents.uploadDocument({
            tenantId,
            userId,
            caseId,
            file: req.file,
            checksum
        });
        const responseBody = documents.toResponse(document);
        await idempotency.saveRecord(idempotencyKey, fingerprint, 201, responseBody);
        return res.status(201).json(responseBody);
    }

    async function listDocuments(req, res) {
        const { tenantId } = req.user;
        const { caseId } = req.params;
        if (!await authorizeCase(req, res, "DOCUMENT_READ")) {
            return;
        }

        const page = Number(req.query.page) || 0;
        const size = Number(req.query.size) || 20;
        const result = await documents.listDocuments({ tenantId, caseId, page, size });
        return res.status(200).json({
            content: result.content.map(documents.toResponse),
            page: result.page,
            size: result.size,
            totalElements: result.totalElements,
            totalPages: result.totalPages
        });
    }

    async function getDocument(req, res) {
        const { tenantId } = req.user;
        const { caseId, documentId } = req.params;
        if (!await authorizeCase(req, res, "DOCUMENT_READ")) {
            return;
        }

        const document = await documents.getDocumentById(tenantId, caseId, documentId);
        if (!document) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }
        return res.status(200).json(documents.toResponse(document));
    }

    async function downloadDocument(req, res) {
        const { tenantId } = req.user;
        const { caseId, documentId } = req.params;
        if (!await authorizeCase(req, res, "DOCUMENT_DOWNLOAD")) {
            return;
        }

        const document = await documents.getDocumentById(tenantId, caseId, documentId);
        if (!document) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }
        if (serviceEnv.enforceScanGate && document.scan_status !== "CLEAN") {
            return res.status(403).json({
                status: 403,
                code: "DOCUMENT_NOT_YET_SCANNED",
                message: `Document scan status is ${document.scan_status}, not CLEAN`,
                path: req.path
            });
        }

        const url = await storage.getPresignedDownloadUrl(document.storage_key, document.filename);
        return res.redirect(302, url);
    }

    async function uploadVersion(req, res) {
        const { tenantId, userId } = req.user;
        const { caseId, documentId } = req.params;
        if (!validateFile(req, res)) {
            return;
        }

        const idempotencyKey = validateIdempotencyKey(req, res);
        if (!idempotencyKey) {
            return;
        }
        if (!await authorizeCase(req, res, "DOCUMENT_UPLOAD")) {
            return;
        }

        const existingDocument = await documents.getDocumentById(tenantId, caseId, documentId);
        if (!existingDocument) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }

        const checksum = documents.computeChecksum(req.file.buffer);
        const fingerprint = `${tenantId}|${userId}|${caseId}|${documentId}|${checksum}`;
        if (await replayIdempotentRequest(req, res, idempotencyKey, fingerprint)) {
            return;
        }

        const updatedDocument = await documents.uploadNewVersion({
            tenantId,
            caseId,
            userId,
            documentId,
            file: req.file,
            checksum
        });
        if (!updatedDocument) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }

        const responseBody = documents.toResponse(updatedDocument);
        await idempotency.saveRecord(idempotencyKey, fingerprint, 201, responseBody);
        return res.status(201).json(responseBody);
    }

    async function listVersions(req, res) {
        const { tenantId } = req.user;
        const { caseId, documentId } = req.params;
        if (!await authorizeCase(req, res, "DOCUMENT_READ")) {
            return;
        }

        const document = await documents.getDocumentById(tenantId, caseId, documentId);
        if (!document) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }
        const versions = await documents.listVersions(documentId);
        return res.status(200).json({ content: versions.map(documents.toVersionResponse) });
    }

    async function downloadVersion(req, res) {
        const { tenantId } = req.user;
        const { caseId, documentId, versionNumber } = req.params;
        if (!await authorizeCase(req, res, "DOCUMENT_DOWNLOAD")) {
            return;
        }

        const document = await documents.getDocumentById(tenantId, caseId, documentId);
        if (!document) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_NOT_FOUND",
                message: "Document not found",
                path: req.path
            });
        }
        if (serviceEnv.enforceScanGate && document.scan_status !== "CLEAN") {
            return res.status(403).json({
                status: 403,
                code: "DOCUMENT_NOT_YET_SCANNED",
                message: `Document scan status is ${document.scan_status}, not CLEAN`,
                path: req.path
            });
        }

        const version = await documents.getVersionByNumber(documentId, Number(versionNumber));
        if (!version) {
            return res.status(404).json({
                status: 404,
                code: "DOCUMENT_VERSION_NOT_FOUND",
                message: "Document version not found",
                path: req.path
            });
        }
        const url = await storage.getPresignedDownloadUrl(version.storage_key, document.filename);
        return res.redirect(302, url);
    }

    return {
        uploadDocument,
        listDocuments,
        getDocument,
        downloadDocument,
        uploadVersion,
        listVersions,
        downloadVersion
    };
}

const controller = createDocumentsController({
    env,
    authorization: authorizationService,
    documents: documentsService,
    idempotency: idempotencyService,
    storage: s3Client
});

module.exports = { ...controller, createDocumentsController };
