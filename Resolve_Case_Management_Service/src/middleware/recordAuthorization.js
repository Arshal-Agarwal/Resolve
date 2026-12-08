const rbacClient = require("../security/rbacClient");
const userTeamClient = require("../security/userTeamClient");
const { HttpError } = require("../errors/HttpError");
const { toAuthorizationSnapshot } = require("../cases/caseMapper");

async function getTeamIds(req) {
    if (!req.currentTeamIdsPromise) {
        req.currentTeamIdsPromise = userTeamClient.getCurrentTeamIds({
            userId: req.userId,
            organizationId: req.organizationId,
            accessToken: req.accessToken
        });
    }
    return req.currentTeamIdsPromise;
}

async function authorizeRecord(req, record, permission) {
    const teamIds = await getTeamIds(req);
    const allowed = await rbacClient.checkRecordAccess({
        permission,
        teamIds,
        recordChain: [toAuthorizationSnapshot(record)],
        accessToken: req.accessToken
    });
    return allowed;
}

async function authorizeRecords(req, records, permission) {
    const teamIds = await getTeamIds(req);
    const decisions = [];
    for (let offset = 0; offset < records.length; offset += 100) {
        const batch = records.slice(offset, offset + 100);
        const checks = batch.map((record) => ({
            permission,
            recordChain: [toAuthorizationSnapshot(record)]
        }));
        const result = await rbacClient.checkRecordAccessBulk({
            checks,
            teamIds,
            accessToken: req.accessToken
        });
        decisions.push(...result);
    }
    return decisions;
}

async function requireRecordAccess(req, record, permission) {
    if (!record || !(await authorizeRecord(req, record, permission))) {
        throw new HttpError(404, "CASE_NOT_FOUND", "Case not found");
    }
}

module.exports = { authorizeRecord, authorizeRecords, requireRecordAccess };
