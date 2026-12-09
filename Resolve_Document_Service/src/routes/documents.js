const express = require("express");
const multer = require("multer");
const env = require("../config/env");
const { authenticate } = require("../middleware/auth");
const controller = require("../controllers/documentsController");
const { AppError } = require("../errors/AppError");

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: env.maxUploadBytes,
        files: 1,
        fields: 10,
        fieldSize: 1024 * 1024,
        parts: 11
    }
});
const router = express.Router({ mergeParams: true });

router.use(authenticate);
for (const parameter of ["caseId", "documentId", "associationId"]) {
    router.param(parameter, (req, res, next, value) => {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
            return next(new AppError(400, "DOCUMENT_RESOURCE_INVALID", `${parameter} must be a UUID`));
        }
        return next();
    });
}
router.param("versionNumber", (req, res, next, value) => {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        return next(new AppError(400, "DOCUMENT_VERSION_INVALID", "versionNumber must be a positive integer"));
    }
    return next();
});

router.post("/", upload.single("file"), controller.uploadDocument);
router.get("/summary", controller.getDashboardSummary);
router.get("/", controller.listDocuments);
router.get("/:documentId/download", controller.downloadDocument);
router.get("/:documentId/preview", controller.previewDocument);
router.get("/:documentId/associations", controller.listAssociations);
router.post("/:documentId/associations", controller.addAssociation);
router.delete("/:documentId/associations/:associationId", controller.unlinkAssociation);

router.post("/:documentId/versions", upload.single("file"), controller.uploadVersion);
router.get("/:documentId/versions", controller.listVersions);
router.get("/:documentId/versions/:versionNumber/download", controller.downloadVersion);
router.delete("/:documentId", controller.archiveDocument);
router.get("/:documentId", controller.getDocument);

module.exports = router;