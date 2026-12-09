const crypto = require("crypto");
const { v4: uuid } = require("uuid");
const pool = require("../db/pool");
const s3Client = require("./s3Client");
const { AppError } = require("../errors/AppError");

const resourceTypes = new Set(["document", "case", "case_task", "workflow_task", "workflow", "approval"]);

function computeChecksum(buffer) {
    return crypto.createHash("sha256").update(buffer).digest("hex");
}

function buildStorageKey(tenantId, documentId, objectId) {
    return `documents/${tenantId}/${documentId}/${objectId}`;
}

function mapAssociation(row) {
    return {
        id: row.id,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        description: row.description,
        createdBy: row.created_by,
        createdAt: row.created_at
    };
}

function toResponse(document, associations = []) {
    const mappedAssociations = associations.map(mapAssociation);
    const caseAssociation = mappedAssociations.find((association) => association.resourceType === "case");
    return {
        id: document.id,
        caseId: caseAssociation ? caseAssociation.resourceId : null,
        organizationId: document.organization_id,
        filename: document.filename,
        mimeType: document.mime_type,
        sizeBytes: Number(document.size_bytes),
        checksum: document.checksum,
        scanStatus: document.scan_status,
        currentVersion: document.current_version,
        uploadedBy: document.uploaded_by,
        createdAt: document.created_at,
        archivedAt: document.archived_at,
        associations: mappedAssociations
    };
}

function toVersionResponse(version) {
    return {
        versionNumber: version.version_number,
        filename: version.filename,
        sizeBytes: Number(version.size_bytes),
        checksum: version.checksum,
        scanStatus: version.scan_status,
        scannedAt: version.scan_completed_at,
        uploadedBy: version.uploaded_by,
        createdAt: version.created_at
    };
}

async function cleanupUploadedObject(storageKey) {
    try {
        await s3Client.deleteObject(storageKey);
    } catch (error) {
        console.error("Document Service could not clean up an uncommitted object", {
            storageKey,
            message: error.message
        });
        throw new AppError(500, "DOCUMENT_STORAGE_CLEANUP_FAILED", "Uncommitted document storage could not be cleaned up", { cause: error });
    }
}

async function withIdempotentUpload({
    tenantId,
    userId,
    operationScope,
    idempotencyKey,
    fingerprint,
    storageKey,
    file,
    persist
}) {
    await s3Client.uploadBuffer(storageKey, file.buffer, file.mimetype);
    let client;
    let transactionOpen = false;
    let outcome;
    let failure;

    try {
        client = await pool.connect();
        await client.query("BEGIN");
        transactionOpen = true;
        const lockKey = `${tenantId}:${userId}:${operationScope}:${idempotencyKey}`;
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);

        const existing = await client.query(
            `SELECT request_fingerprint, status_code, response_body
               FROM document_idempotency_keys
              WHERE tenant_id = $1 AND user_id = $2 AND operation_scope = $3 AND key = $4`,
            [tenantId, userId, operationScope, idempotencyKey]
        );
        if (existing.rowCount) {
            if (existing.rows[0].request_fingerprint !== fingerprint) {
                throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key was already used with a different request");
            }
            outcome = {
                replay: true,
                statusCode: existing.rows[0].status_code,
                responseBody: existing.rows[0].response_body
            };
        } else {
            outcome = await persist(client);
            await client.query(
                `INSERT INTO document_idempotency_keys
                    (tenant_id, user_id, operation_scope, key, request_fingerprint,
                     status_code, response_body)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [tenantId, userId, operationScope, idempotencyKey, fingerprint,
                    outcome.statusCode, outcome.responseBody]
            );
        }
        await client.query("COMMIT");
        transactionOpen = false;
    } catch (error) {
        failure = error;
        if (client && transactionOpen) {
            try {
                await client.query("ROLLBACK");
            } catch (rollbackError) {
                console.error("Document Service transaction rollback failed", {
                    message: rollbackError.message
                });
            }
        }
    } finally {
        if (client) client.release();
    }

    if (failure || (outcome && outcome.replay)) {
        await cleanupUploadedObject(storageKey);
    }
    if (failure) throw failure;
    return outcome;
}

async function insertAssociation(db, { tenantId, documentId, association, userId }, upsert = false) {
    if (!resourceTypes.has(association.resourceType)) {
        throw new AppError(400, "DOCUMENT_ASSOCIATION_INVALID", "Unsupported document association type");
    }
    let targetDocumentId = null;
    if (association.resourceType === "document") {
        if (association.resourceId === documentId) {
            throw new AppError(400, "DOCUMENT_ASSOCIATION_INVALID", "A document cannot be associated with itself");
        }
        const target = await db.query(
            `SELECT id
               FROM documents
               WHERE organization_id = $1 AND id = $2 AND archived_at IS NULL
               FOR SHARE`,
            [tenantId, association.resourceId]
        );
        if (!target.rowCount) {
            throw new AppError(404, "DOCUMENT_RESOURCE_NOT_FOUND", "Associated document not found");
        }
        targetDocumentId = association.resourceId;
    }
    const conflictClause = upsert
        ? `ON CONFLICT (tenant_id, document_id, resource_type, resource_id)
           DO UPDATE SET description = EXCLUDED.description`
        : "";
    const result = await db.query(
        `INSERT INTO document_associations
            (tenant_id, document_id, resource_type, resource_id, target_document_id,
             description, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ${conflictClause}
         RETURNING *`,
        [tenantId, documentId, association.resourceType, association.resourceId,
            targetDocumentId, association.description || null, userId]
    );
    return result.rows[0];
}

async function loadAssociations(db, tenantId, documentId) {
    const result = await db.query(
        `SELECT id, resource_type, resource_id, description, created_by, created_at
           FROM document_associations
          WHERE tenant_id = $1 AND document_id = $2
          ORDER BY created_at, id`,
        [tenantId, documentId]
    );
    return result.rows;
}

async function uploadDocument({
    tenantId, userId, file, checksum, association, idempotencyKey, fingerprint
}) {
    const documentId = uuid();
    const storageKey = buildStorageKey(tenantId, documentId, uuid());
    const outcome = await withIdempotentUpload({
        tenantId,
        userId,
        operationScope: "document-upload",
        idempotencyKey,
        fingerprint,
        storageKey,
        file,
        persist: async (db) => {
            const caseId = association.resourceType === "case" ? association.resourceId : null;
            const inserted = await db.query(
                `INSERT INTO documents
                    (id, organization_id, case_id, uploaded_by, filename, mime_type,
                     size_bytes, checksum, storage_key, scan_status, current_version)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', 1)
                 RETURNING *`,
                [documentId, tenantId, caseId, userId, file.originalname,
                    file.mimetype, file.size, checksum, storageKey]
            );
            await db.query(
                `INSERT INTO document_versions
                    (id, document_id, version_number, storage_key, checksum, size_bytes, uploaded_by, filename)
                 VALUES ($1, $2, 1, $3, $4, $5, $6, $7)`,
                [uuid(), documentId, storageKey, checksum, file.size, userId, file.originalname]
            );
            const associationRow = await insertAssociation(db, {
                tenantId,
                documentId,
                association,
                userId
            });
            const document = inserted.rows[0];
            const responseBody = toResponse(document, [associationRow]);
            const eventPayload = {
                eventId: uuid(),
                eventType: "DocumentUploaded",
                eventVersion: 1,
                tenantId,
                actorId: userId,
                resourceType: "DOCUMENT",
                resourceId: documentId,
                timestamp: new Date().toISOString(),
                metadata: {
                    documentId,
                    ...(association.resourceType === "case" ? { caseId: association.resourceId } : {}),
                    association: {
                        resourceType: association.resourceType,
                        resourceId: association.resourceId
                    },
                    storageKey,
                    checksum
                }
            };
            await db.query(
                `INSERT INTO outbox_events
                    (id, organization_id, aggregate_type, aggregate_id, event_type, payload)
                 VALUES ($1, $2, 'DOCUMENT', $3, 'DocumentUploaded', $4)`,
                [uuid(), tenantId, documentId, eventPayload]
            );
            return { statusCode: 201, responseBody };
        }
    });
    return outcome.replay
        ? { replay: true, responseBody: outcome.responseBody }
        : { replay: false, document: outcome.responseBody };
}

async function uploadNewVersion({
    tenantId, userId, documentId, file, checksum, idempotencyKey, fingerprint
}) {
    const storageKey = buildStorageKey(tenantId, documentId, uuid());
    const outcome = await withIdempotentUpload({
        tenantId,
        userId,
        operationScope: `document-version:${documentId}`,
        idempotencyKey,
        fingerprint,
        storageKey,
        file,
        persist: async (db) => {
            const selected = await db.query(
                `SELECT *
                   FROM documents
                  WHERE id = $1 AND organization_id = $2
                  FOR UPDATE`,
                [documentId, tenantId]
            );
            const document = selected.rows[0];
            if (!document) {
                throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
            }
            if (document.archived_at) {
                throw new AppError(410, "DOCUMENT_ARCHIVED", "Archived documents cannot receive new versions");
            }
            const versionNumber = document.current_version + 1;
            await db.query(
                `INSERT INTO document_versions
                    (id, document_id, version_number, storage_key, checksum, size_bytes, uploaded_by, filename)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [uuid(), documentId, versionNumber, storageKey, checksum, file.size, userId, file.originalname]
            );
            const updated = await db.query(
                `UPDATE documents
                    SET current_version = $1, filename = $2, mime_type = $3,
                        size_bytes = $4, checksum = $5, storage_key = $6, scan_status = 'PENDING'
                  WHERE id = $7 AND organization_id = $8
                  RETURNING *`,
                [versionNumber, file.originalname, file.mimetype, file.size,
                    checksum, storageKey, documentId, tenantId]
            );
            const associations = await loadAssociations(db, tenantId, documentId);
            const responseBody = toResponse(updated.rows[0], associations);
            return { statusCode: 201, responseBody };
        }
    });
    return outcome.replay
        ? { replay: true, responseBody: outcome.responseBody }
        : { replay: false, document: outcome.responseBody };
}

async function getDocumentById(tenantId, documentId) {
    const result = await pool.query(
        `SELECT *
           FROM documents
          WHERE id = $1 AND organization_id = $2`,
        [documentId, tenantId]
    );
    return result.rows[0] || null;
}

async function getDocumentByAssociation(tenantId, resourceType, resourceId, documentId) {
    const result = await pool.query(
        `SELECT d.*
           FROM documents d
           JOIN document_associations a
             ON a.tenant_id = d.organization_id AND a.document_id = d.id
          WHERE d.organization_id = $1 AND d.id = $2
            AND a.resource_type = $3 AND a.resource_id = $4`,
        [tenantId, documentId, resourceType, resourceId]
    );
    return result.rows[0] || null;
}

async function listAssociations(tenantId, documentId) {
    return loadAssociations(pool, tenantId, documentId);
}

async function addAssociation({ tenantId, documentId, userId, association }) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const document = await client.query(
            `SELECT id, archived_at
               FROM documents
              WHERE organization_id = $1 AND id = $2
              FOR UPDATE`,
            [tenantId, documentId]
        );
        if (!document.rowCount) throw new AppError(404, "DOCUMENT_NOT_FOUND", "Document not found");
        if (document.rows[0].archived_at) {
            throw new AppError(410, "DOCUMENT_ARCHIVED", "Archived documents cannot receive associations");
        }

        const inserted = await insertAssociation(
            client,
            { tenantId, documentId, userId, association },
            true
        );
        if (association.resourceType === "case") {
            await client.query(
                `UPDATE documents SET case_id = COALESCE(case_id, $1)
                  WHERE organization_id = $2 AND id = $3`,
                [association.resourceId, tenantId, documentId]
            );
        }
        await client.query("COMMIT");
        return inserted;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function unlinkAssociation({ tenantId, documentId, associationId }) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const deleted = await client.query(
            `DELETE FROM document_associations
              WHERE tenant_id = $1 AND document_id = $2 AND id = $3
              RETURNING resource_type`,
            [tenantId, documentId, associationId]
        );
        if (deleted.rowCount && deleted.rows[0].resource_type === "case") {
            await client.query(
                `UPDATE documents
                    SET case_id = (
                        SELECT resource_id
                          FROM document_associations
                         WHERE tenant_id = $1 AND document_id = $2 AND resource_type = 'case'
                         ORDER BY created_at, id
                         LIMIT 1
                    )
                  WHERE organization_id = $1 AND id = $2`,
                [tenantId, documentId]
            );
        }
        await client.query("COMMIT");
        return deleted.rowCount > 0;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function archiveDocument({ tenantId, userId, documentId }) {
    const result = await pool.query(
        `UPDATE documents
            SET archived_at = COALESCE(archived_at, now()),
                archived_by = COALESCE(archived_by, $1)
          WHERE organization_id = $2 AND id = $3
          RETURNING *`,
        [userId, tenantId, documentId]
    );
    return result.rows[0] || null;
}

async function listLibraryBatch({
    tenantId, afterCreatedAt, afterId, size, resourceType, resourceId, query, scanStatus, includeArchived
}) {
    const result = await pool.query(
        `SELECT d.*
           FROM documents d
          WHERE d.organization_id = $1
            AND ($2::boolean OR d.archived_at IS NULL)
            AND ($3::varchar IS NULL OR EXISTS (
                SELECT 1 FROM document_associations a
                 WHERE a.tenant_id = d.organization_id AND a.document_id = d.id
                   AND a.resource_type = $3 AND a.resource_id = $4
            ))
            AND ($5::text IS NULL OR d.filename ILIKE '%' || $5 || '%')
            AND ($6::timestamptz IS NULL OR (d.created_at, d.id) < ($6::timestamptz, $7::uuid))
            AND ($8::text IS NULL OR d.scan_status = $8)
          ORDER BY d.created_at DESC, d.id DESC
          LIMIT $9`,
        [tenantId, includeArchived, resourceType || null, resourceId || null,
            query || null, afterCreatedAt || null, afterId || null, scanStatus || null, size]
    );
    const ids = result.rows.map((document) => document.id);
    const associationRows = ids.length ? await pool.query(
        `SELECT id, document_id, resource_type, resource_id, description, created_by, created_at
           FROM document_associations
          WHERE tenant_id = $1 AND document_id = ANY($2::uuid[])
          ORDER BY created_at, id`,
        [tenantId, ids]
    ) : { rows: [] };
    const associationsByDocument = new Map(ids.map((id) => [id, []]));
    for (const association of associationRows.rows) {
        associationsByDocument.get(association.document_id).push(association);
    }
    return result.rows.map((document) => ({
        document,
        associations: associationsByDocument.get(document.id)
    }));
}

async function listVersions(tenantId, documentId) {
    const result = await pool.query(
        `SELECT v.*
           FROM document_versions v
           JOIN documents d ON d.id = v.document_id
          WHERE d.organization_id = $1 AND d.id = $2
          ORDER BY v.version_number ASC`,
        [tenantId, documentId]
    );
    return result.rows;
}

async function getVersionByNumber(tenantId, documentId, versionNumber) {
    const result = await pool.query(
        `SELECT v.*
           FROM document_versions v
           JOIN documents d ON d.id = v.document_id
          WHERE d.organization_id = $1 AND d.id = $2 AND v.version_number = $3`,
        [tenantId, documentId, versionNumber]
    );
    return result.rows[0] || null;
}

module.exports = {
    uploadDocument,
    computeChecksum,
    getDocumentById,
    getDocumentByAssociation,
    listAssociations,
    addAssociation,
    unlinkAssociation,
    archiveDocument,
    listLibraryBatch,
    uploadNewVersion,
    listVersions,
    getVersionByNumber,
    toResponse,
    toVersionResponse
};
