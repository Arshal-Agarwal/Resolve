const express = require("express");
const { z } = require("zod");
const { AppError } = require("../errors");
const { authenticate } = require("../auth/middleware");

const querySchema = z.object({
    page: z.coerce.number().int().min(0).max(100000).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    unreadOnly: z.enum(["true", "false"]).default("false")
}).strict();
const uuid = z.string().uuid();

function createNotificationRouter({ verifier, repository }) {
    const router = express.Router();
    router.use(authenticate(verifier));

    router.get("/", async (req, res, next) => {
        try {
            const parsed = querySchema.safeParse(req.query);
            if (!parsed.success) {
                throw new AppError(400, "NOTIFICATION_VALIDATION_ERROR", "Notification query is invalid");
            }
            const { userId, tenantId } = res.locals.auth;
            const page = await repository.list({
                tenantId,
                userId,
                page: parsed.data.page,
                size: parsed.data.size,
                unreadOnly: parsed.data.unreadOnly === "true"
            });
            res.status(200).json(page);
        } catch (error) {
            next(error);
        }
    });

    router.patch("/:id/read", async (req, res, next) => {
        try {
            const parsed = uuid.safeParse(req.params.id);
            if (!parsed.success) {
                throw new AppError(400, "NOTIFICATION_VALIDATION_ERROR", "Notification ID is invalid");
            }
            const notification = await repository.markRead({
                ...res.locals.auth,
                notificationId: parsed.data
            });
            if (!notification) {
                throw new AppError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
            }
            res.status(200).json(notification);
        } catch (error) {
            next(error);
        }
    });

    router.put("/read-all", async (_req, res, next) => {
        try {
            const updatedCount = await repository.markAllRead(res.locals.auth);
            res.status(200).json({ updatedCount });
        } catch (error) {
            next(error);
        }
    });
    return router;
}

module.exports = { createNotificationRouter };
