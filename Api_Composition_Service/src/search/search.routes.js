const { Router } = require("express");
const { ApiError } = require("../errors");
const { parsePage } = require("./search.service");

const TYPES = new Set(["case", "workflow", "task", "user", "team", "role"]);

function createSearchRouter({ authenticate, searchService }) {
    const router = Router();
    router.get("/", authenticate, async (req, res, next) => {
        try {
            const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
            if (query.length < 2 || query.length > 120) {
                throw new ApiError(400, "SEARCH_QUERY_INVALID", "q must contain between 2 and 120 characters");
            }
            const type = req.query.type;
            if (type !== undefined && (typeof type !== "string" || !TYPES.has(type))) {
                throw new ApiError(400, "SEARCH_TYPE_INVALID", "type is not supported");
            }
            const { page, size } = parsePage(req.query);
            const result = await searchService.search({
                query,
                page,
                size,
                type,
                accessToken: req.accessToken
            });
            return res.status(200).json(result);
        } catch (error) {
            return next(error);
        }
    });
    return router;
}

module.exports = { createSearchRouter };
