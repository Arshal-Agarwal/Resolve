require("./testEnv");

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { createScanService } = require("../src/services/scanService");
const { createScanRelay } = require("../src/workers/scanRelay");

const job = {
    version_id: "44444444-4444-4444-8444-444444444444",
    document_id: "55555555-5555-4555-8555-555555555555",
    version_number: 1,
    storage_key: "documents/private/version",
    filename: "file.pdf",
    checksum: "a".repeat(64),
    scan_attempts: 1,
    organization_id: "22222222-2222-4222-8222-222222222222",
    case_id: "33333333-3333-4333-8333-333333333333"
};

function fakeDatabase({ resultRowCount = 1, claimRows = [] } = {}) {
    const calls = [];
    return {
        calls,
        async connect() {
            return {
                async query(sql, values = []) {
                    calls.push({ sql, values });
                    if (sql.includes("WITH candidates")) {
                        return { rowCount: claimRows.length, rows: claimRows };
                    }
                    if (sql.includes("UPDATE document_versions")) {
                        return { rowCount: resultRowCount, rows: resultRowCount ? [{ id: job.version_id }] : [] };
                    }
                    return { rowCount: 1, rows: [] };
                },
                release() {}
            };
        }
    };
}

function queryCall(database, fragment) {
    const call = database.calls.find((entry) => entry.sql.includes(fragment));
    assert.ok(call, `Expected a query containing ${fragment}`);
    return call;
}

describe("document scan lifecycle", () => {
    it("claims queued versions atomically and mirrors SCANNING on the current document", async () => {
        const database = fakeDatabase({ claimRows: [job] });
        const relay = createScanRelay({ database });

        const claimed = await relay.claimPendingVersions();

        assert.deepEqual(claimed, [job]);
        const claim = queryCall(database, "WITH candidates");
        assert.match(claim.sql, /FOR UPDATE SKIP LOCKED/);
        assert.equal(queryCall(database, "UPDATE documents").values[0], job.document_id);
        assert.ok(database.calls.some((call) => call.sql === "COMMIT"));
    });

    it("classifies clean and infected ClamAV results and retains signatures", async () => {
        for (const [result, expected] of [
            [{ isInfected: false, viruses: [] }, { status: "CLEAN", signatures: [] }],
            [{ isInfected: true, viruses: ["Eicar-Test-Signature"] },
                { status: "INFECTED", signatures: ["Eicar-Test-Signature"] }]
        ]) {
            const scanner = createScanService({
                async initializeScanner() {
                    return { async scanStream() { return result; } };
                }
            });
            assert.deepEqual(await scanner.scanBuffer(Buffer.from("sample")), expected);
        }
    });

    it("persists clean scan results and creates one transactional outbox event", async () => {
        const database = fakeDatabase();
        const relay = createScanRelay({
            database,
            storage: { async downloadBuffer() { return Buffer.from("safe"); } },
            scanner: { async scanBuffer() { return { status: "CLEAN", signatures: [] }; } }
        });

        await relay.processVersion(job);

        const update = queryCall(database, "UPDATE document_versions");
        assert.equal(update.values[0], "CLEAN");
        assert.deepEqual(update.values[3], { signatures: [] });
        const event = queryCall(database, "INSERT INTO outbox_events");
        assert.equal(event.values[3].eventType, "DocumentScanned");
        assert.equal(event.values[3].metadata.versionNumber, 1);
        assert.equal(event.values[3].metadata.scanStatus, "CLEAN");
        assert.equal(database.calls.filter((call) => call.sql.includes("INSERT INTO outbox_events")).length, 1);
    });

    it("persists infected status and scanner signatures before emitting the event", async () => {
        const database = fakeDatabase();
        const relay = createScanRelay({
            database,
            storage: { async downloadBuffer() { return Buffer.from("infected"); } },
            scanner: {
                async scanBuffer() {
                    return { status: "INFECTED", signatures: ["Eicar-Test-Signature"] };
                }
            }
        });

        await relay.processVersion(job);

        const update = queryCall(database, "UPDATE document_versions");
        assert.equal(update.values[0], "INFECTED");
        assert.deepEqual(update.values[3], { signatures: ["Eicar-Test-Signature"] });
        assert.equal(queryCall(database, "INSERT INTO outbox_events").values[3].metadata.scanStatus, "INFECTED");
    });

    it("retries scanner failures and emits FAILED only after the configured attempt limit", async () => {
        const logger = { error() {} };
        const scannerFailure = new Error("ClamAV unavailable");
        const retryDatabase = fakeDatabase();
        const retryRelay = createScanRelay({
            database: retryDatabase,
            storage: { async downloadBuffer() { return Buffer.from("sample"); } },
            scanner: { async scanBuffer() { throw scannerFailure; } },
            maxAttempts: 3,
            retryBaseMs: 1000,
            logger
        });
        await retryRelay.processVersion(job);

        const retry = queryCall(retryDatabase, "UPDATE document_versions");
        assert.equal(retry.values[0], "PENDING");
        assert.equal(retry.values[2], 1000);
        assert.equal(retry.values[4], "ClamAV unavailable");
        assert.equal(retryDatabase.calls.some((call) => call.sql.includes("INSERT INTO outbox_events")), false);

        const terminalDatabase = fakeDatabase();
        const terminalRelay = createScanRelay({
            database: terminalDatabase,
            storage: { async downloadBuffer() { throw scannerFailure; } },
            scanner: { async scanBuffer() { return { status: "CLEAN", signatures: [] }; } },
            maxAttempts: 3,
            logger
        });
        await terminalRelay.processVersion({ ...job, scan_attempts: 3 });

        const failed = queryCall(terminalDatabase, "UPDATE document_versions");
        assert.equal(failed.values[0], "FAILED");
        assert.equal(failed.values[4], "ClamAV unavailable");
        assert.equal(queryCall(terminalDatabase, "INSERT INTO outbox_events").values[3].metadata.scanStatus, "FAILED");
    });

    it("does not emit duplicate events when a scan claim is no longer current", async () => {
        const database = fakeDatabase({ resultRowCount: 0 });
        const relay = createScanRelay({ database });

        const recorded = await relay.persistScanResult(job, {
            status: "CLEAN",
            signatures: []
        });

        assert.equal(recorded, false);
        assert.equal(database.calls.some((call) => call.sql.includes("INSERT INTO outbox_events")), false);
    });
});
