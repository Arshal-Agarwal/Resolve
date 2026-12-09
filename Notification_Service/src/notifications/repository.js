function createNotificationRepository(pool) {
    return {
        async list({ tenantId, userId, page, size, unreadOnly }) {
            const filters = ["tenant_id = $1", "user_id = $2"];
            const values = [tenantId, userId];
            if (unreadOnly) filters.push("read_at IS NULL");
            const where = filters.join(" AND ");
            values.push(size, page * size);
            const [rows, count, unread] = await Promise.all([
                pool.query(
                    `SELECT id, event_type, notification_type, title, body,
                            resource_type, resource_id, created_at, read_at
                       FROM notifications
                      WHERE ${where}
                      ORDER BY created_at DESC, id DESC
                      LIMIT $${values.length - 1} OFFSET $${values.length}`,
                    values
                ),
                pool.query(
                    `SELECT count(*)::int AS total FROM notifications WHERE ${where}`,
                    values.slice(0, 2)
                ),
                pool.query(
                    `SELECT count(*)::int AS total
                       FROM notifications
                      WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL`,
                    [tenantId, userId]
                )
            ]);
            const totalElements = count.rows[0].total;
            return {
                content: rows.rows.map(mapNotification),
                page,
                size,
                totalElements,
                totalPages: Math.ceil(totalElements / size),
                unreadCount: unread.rows[0].total
            };
        },

        async markRead({ tenantId, userId, notificationId }) {
            const updated = await pool.query(
                `UPDATE notifications
                    SET read_at = COALESCE(read_at, now())
                  WHERE tenant_id = $1 AND user_id = $2 AND id = $3
                  RETURNING id, event_type, notification_type, title, body,
                            resource_type, resource_id, created_at, read_at`,
                [tenantId, userId, notificationId]
            );
            return updated.rowCount ? mapNotification(updated.rows[0]) : null;
        },

        async markAllRead({ tenantId, userId }) {
            const result = await pool.query(
                `UPDATE notifications
                    SET read_at = now()
                  WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL`,
                [tenantId, userId]
            );
            return result.rowCount;
        },

        async recordAttempt({ topic, partition, offset, eventId, rawMessage }) {
            const result = await pool.query(
                `INSERT INTO notification_event_processing
                    (topic, partition, "offset", event_id, attempt_count, raw_message)
                 VALUES ($1, $2, $3, $4, 1, $5)
                 ON CONFLICT (topic, partition, "offset") DO UPDATE
                    SET event_id = COALESCE(notification_event_processing.event_id, EXCLUDED.event_id),
                        attempt_count = CASE
                            WHEN notification_event_processing.status = 'PENDING'
                            THEN notification_event_processing.attempt_count + 1
                            ELSE notification_event_processing.attempt_count
                        END,
                        raw_message = COALESCE(notification_event_processing.raw_message, EXCLUDED.raw_message),
                        updated_at = now()
                 RETURNING attempt_count, status`,
                [topic, partition, offset, eventId, rawMessage]
            );
            return result.rows[0];
        },

        async markDeadLettered({ topic, partition, offset, eventId, error }) {
            await pool.query(
                `UPDATE notification_event_processing
                    SET event_id = COALESCE(event_id, $4),
                        status = 'DEAD_LETTERED', last_error = $5, updated_at = now()
                  WHERE topic = $1 AND partition = $2 AND "offset" = $3`,
                [topic, partition, offset, eventId, String(error).slice(0, 2000)]
            );
        },

        async persistEvent(event, notifications, coordinates) {
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const receipt = await client.query(
                    `INSERT INTO notification_event_receipts (event_id, tenant_id, event_type)
                     VALUES ($1, $2, $3)
                     ON CONFLICT (event_id) DO NOTHING
                     RETURNING event_id`,
                    [event.eventId, event.tenantId, event.eventType]
                );
                if (receipt.rowCount) {
                    for (const notification of notifications) {
                        await client.query(
                            `INSERT INTO notifications (
                                tenant_id, user_id, event_id, event_type, notification_type,
                                title, body, resource_type, resource_id
                             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                             ON CONFLICT (tenant_id, user_id, event_id) DO NOTHING`,
                            [
                                event.tenantId,
                                notification.userId,
                                event.eventId,
                                event.eventType,
                                notification.type,
                                notification.title,
                                notification.body,
                                event.resourceType,
                                event.resourceId
                            ]
                        );
                    }
                }
                await client.query(
                    `UPDATE notification_event_processing
                        SET event_id = COALESCE(event_id, $4), status = 'PROCESSED',
                            last_error = NULL, updated_at = now()
                      WHERE topic = $1 AND partition = $2 AND "offset" = $3`,
                    [coordinates.topic, coordinates.partition, coordinates.offset, event.eventId]
                );
                await client.query("COMMIT");
                return receipt.rowCount > 0;
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            } finally {
                client.release();
            }
        }
    };
}

function mapNotification(row) {
    return {
        id: row.id,
        eventType: row.event_type,
        type: row.notification_type,
        title: row.title,
        body: row.body,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        isRead: row.read_at !== null,
        createdAt: row.created_at,
        readAt: row.read_at
    };
}

module.exports = { createNotificationRepository, mapNotification };
