const express = require("express");
const multer = require("multer");
const env = require("../config/env");
const { authenticate } = require("../middleware/auth");
const controller = require("../controllers/documentsController");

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
router.post("/", upload.single("file"), controller.uploadDocument);
router.get("/", controller.listDocuments);
router.get("/:documentId", controller.getDocument);
router.get("/:documentId/download", controller.downloadDocument);

router.post("/:documentId/versions", upload.single("file"), controller.uploadVersion);
router.get("/:documentId/versions", controller.listVersions);
router.get("/:documentId/versions/:versionNumber/download", controller.downloadVersion);

module.exports = router;