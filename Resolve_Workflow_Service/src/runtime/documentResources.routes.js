const express = require("express");
const { asyncHandler } = require("../utils/asyncHandler");
const { authenticateDocumentService } = require("../middleware/internalServiceAuth");
const controller = require("./documentResources.controller");

const router = express.Router();

router.get(
    "/document-resources/:resourceType/:resourceId",
    authenticateDocumentService,
    asyncHandler(controller.get)
);

module.exports = { router };
