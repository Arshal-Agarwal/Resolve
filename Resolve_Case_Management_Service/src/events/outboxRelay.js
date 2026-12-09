const { pool } = require("../db/pool");
const producer = require("./producer");
const env = require("../config/env");

const BATCH_SIZE = 25;
const MAX_RETRIES = 5;

async function claimPendingEvents() {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query(
            `WITH candidates AS (
                SELECT event_id
                  FROM case_event_outbox
                 WHERE (status = 'pending' AND available_at <= now())
                    OR (status = 'processing' AND claimed_at < now() - interval '1 minute')
                 ORDER BY created_at, event_id
                 LIMIT $1
                 FOR UPDATE SKIP LOCKED
             )
             UPDATE case_event_outbox AS events
                SET status = 'processing', claimed_at = now()
               FROM candidates
              WHERE events.event_id = candidates.event_id
             RETURNING events.event_id, events.topic, events.aggregate_id,
                       events.payload, events.retry_count`,
            [BATCH_SIZE]
        );
        await client.query("COMMIT");
        return result.rows;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function updateEvent(event, sql, values) {
    await pool.query(sql, values);
}

async function scheduleRetry(event, error) {
    const retryCount = event.retry_count + 1;
    const message = String(error && error.message ? error.message : error).slice(0, 2000);
    if (retryCount >= MAX_RETRIES) {
        try {
            await producer.publish(`${event.topic}.dlq`, event.aggregate_id, {
                ...event.payload,
                delivery: { failedAt: new Date().toISOString(), error: message }
            });
        } catch (dlqError) {
            const delayMs = Math.min(1000 * (2 ** retryCount), 300000);
            await updateEvent(
                event,
                `UPDATE case_event_outbox
                    SET status = 'pending', retry_count = $2,
                        available_at = now() + ($3 || ' milliseconds')::interval,
                        claimed_at = NULL, last_error = $4
                  WHERE event_id = $1`,
                [event.event_id, retryCount, delayMs, String(dlqError).slice(0, 2000)]
            );
            return;
        }
        await updateEvent(
            event,
            `UPDATE case_event_outbox
                SET status = 'failed', retry_count = $2, claimed_at = NULL, last_error = $3
              WHERE event_id = $1`,
            [event.event_id, retryCount, message]
        );
        return;
    }

    const delayMs = Math.min(1000 * (2 ** retryCount), 300000);
    await updateEvent(
        event,
        `UPDATE case_event_outbox
            SET status = 'pending', retry_count = $2,
                available_at = now() + ($3 || ' milliseconds')::interval,
                claimed_at = NULL, last_error = $4
          WHERE event_id = $1`,
        [event.event_id, retryCount, delayMs, message]
    );
}

async function publishEvent(event) {
    try {
        await producer.publish(event.topic, event.aggregate_id, event.payload);
        await updateEvent(
            event,
            `UPDATE case_event_outbox
                SET status = 'published', published_at = now(), claimed_at = NULL, last_error = NULL
              WHERE event_id = $1`,
            [event.event_id]
        );
    } catch (error) {
        await scheduleRetry(event, error);
    }
}

async function runOutboxRelay() {
    const events = await claimPendingEvents();
    for (const event of events) await publishEvent(event);
}

function startOutboxRelay(logger = console) {
    let active = false;
    let stopped = false;
    const tick = async () => {
        if (active || stopped) return;
        active = true;
        try {
            await runOutboxRelay();
        } catch (error) {
            logger.error("Case event outbox relay failed", error);
        } finally {
            active = false;
        }
    };
    void tick();
    const timer = setInterval(() => void tick(), env.outboxPollIntervalMs);
    timer.unref();
    return async () => {
        stopped = true;
        clearInterval(timer);
        while (active) await new Promise((resolve) => setTimeout(resolve, 10));
        await producer.disconnect();
    };
}

module.exports = { claimPendingEvents, runOutboxRelay, publishEvent, startOutboxRelay };
