const repository = require("./cases.repository");
const { authorizeRecords } = require("../middleware/recordAuthorization");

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
        }
    };
}

module.exports = createCasesService({
    casesRepository: repository,
    authorizeCandidates: authorizeRecords
});
module.exports.createCasesService = createCasesService;
