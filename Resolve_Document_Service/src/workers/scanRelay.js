const { v4: uuid } = require("uuid");
const pool = require("../db/pool");
const env = require("../config/env");
const s3Client = require("../services/s3Client");
const scanService = require("../services/scanService");

const BATCH_SIZE = 20;

function createScanRelay({
    database = pool,
    storage = s3Client,
    scanner = scanService,
    logger = console,
    maxAttempts = env.scanMaxAttempts,
    retryBaseMs = env.scanRetryBaseMs,
    staleAfterMs = env.scanStaleAfterMs
} = {}) {
    let isRunning = false;

    async function claimPendingVersions() {
        const client = await database.connect();
        let transactionOpen = false;
        try {
            await client.query("BEGIN");
            transactionOpen = true;
            const result = await client.query(
                `WITH candidates AS (
                    SELECT id
                      FROM document_versions
                     WHERE (scan_status = 'PENDING' AND scan_next_attempt_at <= now())
                        OR (scan_status = 'SCANNING' AND
                            scan_started_at <= now() - ($2::double precision * interval '1 millisecond'))
                     ORDER BY COALESCE(scan_next_attempt_at, scan_started_at), created_at, id
                     LIMIT $1
                     FOR UPDATE SKIP LOCKED
                 )
                 UPDATE document_versions AS version
                    SET scan_status = 'SCANNING',
                        scan_attempts = version.scan_attempts + 1,
                        scan_started_at = now(),
                        scan_next_attempt_at = NULL,
                        scan_error = NULL
                   FROM candidates, documents AS document
                  WHERE version.id = candidates.id
                    AND document.id = version.document_id
                 RETURNING version.id AS version_id, version.document_id,
                           version.version_number, version.storage_key,
                           version.filename, version.checksum, version.scan_attempts,
                           document.organization_id, document.case_id`,
                [BATCH_SIZE, staleAfterMs]
            );

            for (const version of result.rows) {
                await client.query(
                    `UPDATE documents
                        SET scan_status = 'SCANNING'
                      WHERE id = $1 AND organization_id = $2 AND current_version = $3`,
                    [version.document_id, version.organization_id, version.version_number]
                );
            }
            await client.query("COMMIT");
            transactionOpen = false;
            return result.rows;
        } catch (error) {
            if (transactionOpen) {
                try {
                    await client.query("ROLLBACK");
                } catch (rollbackError) {
                    logger.error("Document scan claim rollback failed", {
                        message: rollbackError.message
                    });
                }
            }
            throw error;
        } finally {
            client.release();
        }
    }

    async function persistScanResult(version, { status, signatures = [], error = null }) {
        const client = await database.connect();
        let transactionOpen = false;
        try {
            await client.query("BEGIN");
            transactionOpen = true;
            const terminal = status !== "PENDING";
            const result = await client.query(
                `UPDATE document_versions
                    SET scan_status = $1,
                        scan_started_at = NULL,
                        scan_completed_at = CASE WHEN $2 THEN now() ELSE NULL END,
                        scan_next_attempt_at = CASE
                            WHEN $2 THEN NULL
                            ELSE now() + ($3::double precision * interval '1 millisecond')
                        END,
                        scan_result = $4::jsonb,
                        scan_error = $5
                  WHERE id = $6 AND document_id = $7 AND version_number = $8
                    AND scan_status = 'SCANNING' AND scan_attempts = $9
                 RETURNING id`,
                [
                    status,
                    terminal,
                    retryDelayMs(version.scan_attempts, retryBaseMs),
                    terminal && status !== "FAILED" ? { signatures } : null,
                    error,
                    version.version_id,
                    version.document_id,
                    version.version_number,
                    version.scan_attempts
                ]
            );

            if (!result.rowCount) {
                await client.query("COMMIT");
                transactionOpen = false;
                return false;
            }

            await client.query(
                `UPDATE documents
                    SET scan_status = $1
                  WHERE id = $2 AND organization_id = $3 AND current_version = $4`,
                [status, version.document_id, version.organization_id, version.version_number]
            );

            if (terminal) {
                const metadata = {
                    documentId: version.document_id,
                    versionNumber: version.version_number,
                    checksum: version.checksum,
                    scanStatus: status,
                    ...(version.case_id ? { caseId: version.case_id } : {}),
                    ...(status === "CLEAN" || status === "INFECTED"
                        ? { scanResult: { signatures } }
                        : {})
                };
                const eventPayload = {
                    eventId: uuid(),
                    eventType: "DocumentScanned",
                    eventVersion: 1,
                    tenantId: version.organization_id,
                    actorId: null,
                    resourceType: "DOCUMENT",
                    resourceId: version.document_id,
                    timestamp: new Date().toISOString(),
                    metadata
                };
                await client.query(
                    `INSERT INTO outbox_events
                        (id, organization_id, aggregate_type, aggregate_id, event_type, payload)
                     VALUES ($1, $2, 'DOCUMENT', $3, 'DocumentScanned', $4)`,
                    [uuid(), version.organization_id, version.document_id, eventPayload]
                );
            }

            await client.query("COMMIT");
            transactionOpen = false;
            return true;
        } catch (error) {
            if (transactionOpen) {
                try {
                    await client.query("ROLLBACK");
                } catch (rollbackError) {
                    logger.error("Document scan result rollback failed", {
                        message: rollbackError.message
                    });
                }
            }
            throw error;
        } finally {
            client.release();
        }
    }

    function normalizeResult(result) {
        if (!result || !["CLEAN", "INFECTED"].includes(result.status)) {
            throw new Error("Scanner returned an invalid scan status");
        }
        if (!Array.isArray(result.signatures) ||
            !result.signatures.every((signature) => typeof signature === "string")) {
            throw new Error("Scanner returned invalid scan signatures");
        }
        return { status: result.status, signatures: result.signatures.slice(0, 50) };
    }

    async function processVersion(version) {
        let result;
        try {
            const buffer = await storage.downloadBuffer(version.storage_key);
            result = normalizeResult(await scanner.scanBuffer(buffer));
        } catch (error) {
            const message = String(error && error.message ? error.message : error || "Scanner failure")
                .slice(0, 2000);
            const terminal = version.scan_attempts >= maxAttempts;
            logger.error("Document version scan attempt failed", {
                documentId: version.document_id,
                versionNumber: version.version_number,
                attempt: version.scan_attempts,
                terminal,
                message
            });
            await persistScanResult(version, {
                status: terminal ? "FAILED" : "PENDING",
                error: message
            });
            return;
        }
        await persistScanResult(version, result);
    }

    async function runScanRelay() {
        if (isRunning) return;
        isRunning = true;
        try {
            const versions = await claimPendingVersions();
            for (const version of versions) {
                await processVersion(version);
            }
        } finally {
            isRunning = false;
        }
    }

    return { runScanRelay, claimPendingVersions, processVersion, persistScanResult };
}

function retryDelayMs(attempt, baseMs) {
    return Math.min(baseMs * (2 ** Math.max(0, attempt - 1)), 5 * 60 * 1000);
}

const defaultRelay = createScanRelay();
module.exports = { ...defaultRelay, createScanRelay };
