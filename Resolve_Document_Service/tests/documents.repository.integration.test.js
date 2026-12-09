require("./testEnv");

const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const pool = require("../src/db/pool");
const storage = require("../src/services/s3Client");
const documents = require("../src/services/documentsService");
const { createScanRelay } = require("../src/workers/scanRelay");
const { runMigrations } = require("../scripts/migrate");
const { AppError } = require("../src/errors/AppError");

const integrationTest = process.env.DOCUMENT_TEST_DATABASE_URL ? test : test.skip;

integrationTest("normalized associations preserve shared objects, versions, checksums and idempotent retries", async () => {
    const tenantId = randomUUID();
    const otherTenantId = randomUUID();
    const userId = randomUUID();
    const caseId = randomUUID();
    const objects = new Map();
    const originalUpload = storage.uploadBuffer;
    const originalDelete = storage.deleteObject;
    let databaseReady = false;
    storage.uploadBuffer = async (key, bytes) => objects.set(key, Buffer.from(bytes));
    storage.deleteObject = async (key) => objects.delete(key);

    async function upload(resourceType, resourceId, key) {
        const bytes = Buffer.from(`content-${resourceType}`);
        return documents.uploadDocument({
            tenantId,
            userId,
            file: {
                buffer: bytes,
                originalname: `${resourceType}.txt`,
                mimetype: "text/plain",
                size: bytes.length
            },
            checksum: documents.computeChecksum(bytes),
            association: { resourceType, resourceId },
            idempotencyKey: key,
            fingerprint: documents.computeChecksum(Buffer.from(`${key}:${resourceType}:${resourceId}`))
        });
    }

    try {
        await runMigrations();
        databaseReady = true;
        const caseDocument = await upload("case", caseId, "initial-case-upload");
        const caseDocumentId = caseDocument.document.id;
        assert.equal((await documents.getDocumentByAssociation(
            tenantId,
            "case",
            caseId,
            caseDocumentId
        )).id, caseDocumentId);
        const caseLibrary = await documents.listLibraryBatch({
            tenantId,
            size: 100,
            resourceType: "case",
            resourceId: caseId,
            query: "case",
            includeArchived: false
        });
        assert.equal(caseLibrary.some((item) => item.document.id === caseDocumentId), true);
        const associations = [
            ["case_task", randomUUID()],
            ["workflow_task", randomUUID()],
            ["workflow", randomUUID()],
            ["approval", randomUUID()],
            ["document", caseDocumentId]
        ];
        const contextDocuments = [];
        for (const [resourceType, resourceId] of associations) {
            contextDocuments.push(await upload(
                resourceType,
                resourceId,
                `upload-${resourceType}`
            ));
        }
        assert.equal(contextDocuments.length, 5);

        const scanRelay = createScanRelay({
            database: pool,
            storage: {
                async downloadBuffer(storageKey) {
                    const bytes = objects.get(storageKey);
                    assert.ok(bytes, "the current version must remain in object storage");
                    return bytes;
                }
            },
            scanner: { async scanBuffer() { return { status: "CLEAN", signatures: [] }; } }
        });
        const pendingVersion = await documents.getVersionByNumber(tenantId, caseDocumentId, 1);
        assert.equal(pendingVersion.scan_status, "PENDING");
        await pool.query(
            `UPDATE document_versions
                SET scan_status = 'SCANNING', scan_attempts = 1, scan_started_at = now()
              WHERE id = $1`,
            [pendingVersion.id]
        );
        await scanRelay.processVersion({
            version_id: pendingVersion.id,
            document_id: caseDocumentId,
            version_number: 1,
            storage_key: pendingVersion.storage_key,
            filename: pendingVersion.filename,
            checksum: pendingVersion.checksum,
            scan_attempts: 1,
            organization_id: tenantId,
            case_id: caseId
        });
        const scannedDocument = await documents.getDocumentById(tenantId, caseDocumentId);
        assert.equal(scannedDocument.scan_status, "CLEAN");
        const scannedVersion = await documents.getVersionByNumber(tenantId, caseDocumentId, 1);
        assert.equal(scannedVersion.scan_status, "CLEAN");
        assert.deepEqual(scannedVersion.scan_result, { signatures: [] });
        const scanEvents = await pool.query(
            `SELECT id, payload FROM outbox_events
              WHERE organization_id = $1 AND aggregate_id = $2 AND event_type = 'DocumentScanned'`,
            [tenantId, caseDocumentId]
        );
        assert.equal(scanEvents.rowCount, 1);
        assert.equal(scanEvents.rows[0].payload.metadata.versionNumber, 1);
        assert.equal(scanEvents.rows[0].payload.metadata.scanStatus, "CLEAN");
        await scanRelay.persistScanResult({
            version_id: scannedVersion.id,
            document_id: caseDocumentId,
            version_number: 1,
            checksum: scannedVersion.checksum,
            scan_attempts: scannedVersion.scan_attempts,
            organization_id: tenantId,
            case_id: caseId
        }, { status: "CLEAN", signatures: [] });
        const duplicateCheck = await pool.query(
            `SELECT id FROM outbox_events
              WHERE organization_id = $1 AND aggregate_id = $2 AND event_type = 'DocumentScanned'`,
            [tenantId, caseDocumentId]
        );
        assert.equal(duplicateCheck.rowCount, 1);

        const otherTenantDocument = await documents.uploadDocument({
            tenantId: otherTenantId,
            userId,
            file: {
                buffer: Buffer.from("other-tenant"),
                originalname: "other.txt",
                mimetype: "text/plain",
                size: 12
            },
            checksum: documents.computeChecksum(Buffer.from("other-tenant")),
            association: { resourceType: "case", resourceId: randomUUID() },
            idempotencyKey: "other-tenant-upload",
            fingerprint: "b".repeat(64)
        });
        await assert.rejects(upload("document", otherTenantDocument.document.id, "cross-tenant-target"), (error) =>
            error instanceof AppError && error.status === 404
        );

        const retryKey = "same-upload-retry";
        const firstRetry = await upload("case", caseId, retryKey);
        const objectCountBeforeReplay = objects.size;
        const replay = await upload("case", caseId, retryKey);
        assert.equal(replay.replay, true);
        assert.equal(replay.responseBody.id, firstRetry.document.id);
        assert.equal(objects.size, objectCountBeforeReplay);
        const changedBytes = Buffer.from("changed request body");
        await assert.rejects(documents.uploadDocument({
            tenantId,
            userId,
            file: {
                buffer: changedBytes,
                originalname: "changed.txt",
                mimetype: "text/plain",
                size: changedBytes.length
            },
            checksum: documents.computeChecksum(changedBytes),
            association: { resourceType: "case", resourceId: caseId },
            idempotencyKey: retryKey,
            fingerprint: documents.computeChecksum(changedBytes)
        }), (error) => error instanceof AppError && error.status === 409);

        const sharedId = firstRetry.document.id;
        const secondAssociation = await documents.addAssociation({
            tenantId,
            documentId: sharedId,
            userId,
            association: { resourceType: "workflow_task", resourceId: randomUUID() }
        });
        const associationsBeforeUnlink = await documents.listAssociations(tenantId, sharedId);
        assert.equal(associationsBeforeUnlink.length, 2);
        assert.equal(await documents.unlinkAssociation({
            tenantId,
            documentId: sharedId,
            associationId: secondAssociation.id
        }), true);
        const sharedDocument = await documents.getDocumentById(tenantId, sharedId);
        assert.equal(objects.has(sharedDocument.storage_key), true);
        assert.equal((await documents.listAssociations(tenantId, sharedId)).length, 1);

        const versionBytes = Buffer.from("updated-version");
        const versionChecksum = documents.computeChecksum(versionBytes);
        const version = await documents.uploadNewVersion({
            tenantId,
            userId,
            documentId: sharedId,
            file: {
                buffer: versionBytes,
                originalname: "updated.txt",
                mimetype: "text/plain",
                size: versionBytes.length
            },
            checksum: versionChecksum,
            idempotencyKey: "version-two",
            fingerprint: documents.computeChecksum(versionBytes)
        });
        assert.equal(version.document.currentVersion, 2);
        const versions = await documents.listVersions(tenantId, sharedId);
        assert.equal(versions.length, 2);
        assert.equal(versions[1].checksum, versionChecksum);
        assert.equal((await documents.getVersionByNumber(tenantId, sharedId, 2)).checksum, versionChecksum);

        const archived = await documents.archiveDocument({ tenantId, userId, documentId: sharedId });
        assert.ok(archived.archived_at);
        assert.equal(objects.size > 0, true);
        const activeLibrary = await documents.listLibraryBatch({
            tenantId,
            size: 100,
            resourceType: "case",
            resourceId: caseId,
            includeArchived: false
        });
        assert.equal(activeLibrary.some((item) => item.document.id === sharedId), false);
        const archivedLibrary = await documents.listLibraryBatch({
            tenantId,
            size: 100,
            resourceType: "case",
            resourceId: caseId,
            includeArchived: true
        });
        assert.equal(archivedLibrary.some((item) => item.document.id === sharedId), true);
    } finally {
        storage.uploadBuffer = originalUpload;
        storage.deleteObject = originalDelete;
        if (databaseReady) {
            await pool.query(
                "DELETE FROM document_associations WHERE tenant_id = ANY($1::uuid[])",
                [[tenantId, otherTenantId]]
            );
            await pool.query(
                "DELETE FROM document_idempotency_keys WHERE tenant_id = ANY($1::uuid[])",
                [[tenantId, otherTenantId]]
            );
            await pool.query(
                "DELETE FROM outbox_events WHERE organization_id = ANY($1::uuid[])",
                [[tenantId, otherTenantId]]
            );
            await pool.query(
                "DELETE FROM documents WHERE organization_id = ANY($1::uuid[])",
                [[tenantId, otherTenantId]]
            );
        }
        await pool.end();
    }
});
