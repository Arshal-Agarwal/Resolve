const { getPool } = require('../db/pool');
const producer = require('./producer');

const BATCH_SIZE = 25;
const MAX_RETRIES = 5;

async function claimPendingEvents() {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `WITH candidates AS (
         SELECT id
         FROM audit_outbox
         WHERE (status = 'PENDING' AND available_at <= now())
            OR (status = 'PROCESSING' AND claimed_at < now() - interval '1 minute')
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE audit_outbox AS events
       SET status = 'PROCESSING', claimed_at = now()
       FROM candidates
       WHERE events.id = candidates.id
       RETURNING events.id, events.topic, events.aggregate_id, events.payload, events.retry_count`,
      [BATCH_SIZE],
    );
    await client.query('COMMIT');
    return result.rows;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function markPublished(id) {
  await getPool().query(
    `UPDATE audit_outbox
     SET status = 'PUBLISHED', published_at = now(), claimed_at = NULL, last_error = NULL
     WHERE id = $1`,
    [id],
  );
}

async function scheduleRetry(event, error) {
  const retryCount = event.retry_count + 1;
  const message = String(error && error.message ? error.message : error).slice(0, 2000);
  if (retryCount >= MAX_RETRIES) {
    await getPool().query(
      `UPDATE audit_outbox
       SET status = 'FAILED', retry_count = $2, claimed_at = NULL, last_error = $3
       WHERE id = $1`,
      [event.id, retryCount, message],
    );
    try {
      await producer.publish(`${event.topic}.dlq`, event.aggregate_id, event.payload);
    } catch (dlqError) {
      console.error('Failed to publish RBAC audit event to DLQ', dlqError);
    }
    return;
  }

  const delayMs = Math.min(1000 * (2 ** retryCount), 300000);
  await getPool().query(
    `UPDATE audit_outbox
     SET status = 'PENDING',
         retry_count = $2,
         available_at = now() + ($3 || ' milliseconds')::interval,
         claimed_at = NULL,
         last_error = $4
     WHERE id = $1`,
    [event.id, retryCount, delayMs, message],
  );
}

async function runOutboxRelay() {
  const events = await claimPendingEvents();
  for (const event of events) {
    try {
      await producer.publish(event.topic, event.aggregate_id, event.payload);
      await markPublished(event.id);
    } catch (error) {
      await scheduleRetry(event, error);
    }
  }
}

module.exports = { runOutboxRelay };
