const repository = require("./cases.repository");
const { authorizeRecords } = require("../middleware/recordAuthorization");
const { toCaseResponse } = require("./caseMapper");

function createCasesService({ casesRepository, authorizeCandidates }) {
    return {
        async listCases({ req, tenantId, filters, page, size }) {
            const candidateTotal = await casesRepository.countCandidates({ tenantId, filters });
            const firstIndex = page * size;
            const lastIndex = firstIndex + size;
            const content = [];
            let totalElements = 0;

            for (let offset = 0; offset < candidateTotal; offset += 100) {
                const candidates = await casesRepository.listCandidateBatch({
                    tenantId,
                    filters,
                    sort: filters.sort,
                    sortDirection: filters.sortDirection,
                    limit: 100,
                    offset
                });
                if (candidates.length === 0) {
                    break;
                }
                const decisions = await authorizeCandidates(req, candidates, "CASE_READ");
                if (decisions.length !== candidates.length ||
                    decisions.some((decision) => typeof decision !== "boolean")) {
                    throw new Error("Case authorization decisions must align with candidate records");
                }
                for (let index = 0; index < candidates.length; index += 1) {
                    if (!decisions[index]) {
                        continue;
                    }
                    if (totalElements >= firstIndex && totalElements < lastIndex) {
                        content.push(candidates[index]);
                    }
                    totalElements += 1;
                }
            }

            return {
                content,
                page,
                size,
                totalElements,
                totalPages: Math.ceil(totalElements / size)
            };
        },

        async getDashboardSummary({ req, tenantId }) {
            const filters = { sort: "updatedAt", sortDirection: "desc" };
            const candidateTotal = await casesRepository.countCandidates({ tenantId, filters: {} });
            const summary = {
                total: 0,
                byStatus: { open: 0, in_review: 0, blocked: 0, resolved: 0 },
                byPriority: { low: 0, medium: 0, high: 0 },
                recentCases: []
            };

            for (let offset = 0; offset < candidateTotal; offset += 100) {
                const candidates = await casesRepository.listCandidateBatch({
                    tenantId,
                    filters: {},
                    sort: filters.sort,
                    sortDirection: filters.sortDirection,
                    limit: 100,
                    offset
                });
                if (!candidates.length) break;
                const decisions = await authorizeCandidates(req, candidates, "CASE_READ");
                if (decisions.length !== candidates.length ||
                    decisions.some((decision) => typeof decision !== "boolean")) {
                    throw new Error("Case authorization decisions must align with candidate records");
                }
                for (let index = 0; index < candidates.length; index += 1) {
                    if (!decisions[index]) continue;
                    const item = toCaseResponse(candidates[index]);
                    summary.total += 1;
                    summary.byStatus[item.status] += 1;
                    summary.byPriority[item.priority] += 1;
                    if (summary.recentCases.length < 5) summary.recentCases.push(item);
                }
            }
            return summary;
        }
    };
}

module.exports = createCasesService({
    casesRepository: repository,
    authorizeCandidates: authorizeRecords
});
module.exports.createCasesService = createCasesService;
