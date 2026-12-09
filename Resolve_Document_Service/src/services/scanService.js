const NodeClam = require("clamscan");
const { Readable } = require("stream");
const env = require("../config/env");

function createScanService({ initializeScanner } = {}) {
    let scannerPromise;

    async function getScanner() {
        if (!scannerPromise) {
            scannerPromise = initializeScanner
                ? Promise.resolve().then(initializeScanner)
                : new NodeClam().init({
                    clamdscan: {
                        host: env.clamavHost,
                        port: env.clamavPort,
                        timeout: env.scanTimeoutMs
                    }
                });
            scannerPromise = scannerPromise.catch((error) => {
                scannerPromise = null;
                throw error;
            });
        }
        return scannerPromise;
    }

    async function scanBuffer(buffer) {
        if (!Buffer.isBuffer(buffer)) {
            throw new TypeError("Document scan input must be a Buffer");
        }
        const scanner = await getScanner();
        const result = await scanner.scanStream(Readable.from(buffer));
        if (!result || typeof result.isInfected !== "boolean") {
            throw new Error("ClamAV returned an invalid scan result");
        }
        return {
            status: result.isInfected ? "INFECTED" : "CLEAN",
            signatures: Array.isArray(result.viruses) ? result.viruses.slice(0, 50) : []
        };
    }

    return { scanBuffer };
}

module.exports = { ...createScanService(), createScanService };