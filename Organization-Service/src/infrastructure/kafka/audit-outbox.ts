import type { Prisma, PrismaClient } from '@prisma/client';
import type { Producer } from 'kafkajs';
import type { Logger } from 'pino';

const BATCH_SIZE = 25;
const MAX_RETRIES = 5;

interface OutboxEvent {
  id: bigint;
  topic: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  retryCount: number;
}

export function createAuditOutboxRelay(
  prisma: PrismaClient,
  producer: Producer,
  logger: Logger,
  pollIntervalMs: number,
): { start(): void; stop(): Promise<void>; checkReady(): Promise<void> } {
  let connected = false;
  let polling = false;
  let timer: NodeJS.Timeout | undefined;

  async function connect(): Promise<void> {
    if (connected) return;
    await producer.connect();
    connected = true;
  }

  async function claimPendingEvents(): Promise<OutboxEvent[]> {
    return prisma.$transaction(async (transaction) => {
      const events = await transaction.$queryRaw<OutboxEvent[]>`
        SELECT id, topic, aggregate_id AS aggregateId, payload, retry_count AS retryCount
        FROM audit_outbox
        WHERE (status = 'PENDING' AND available_at <= CURRENT_TIMESTAMP)
           OR (status = 'PROCESSING' AND claimed_at < CURRENT_TIMESTAMP - INTERVAL 1 MINUTE)
        ORDER BY created_at
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      `;
      for (const event of events) {
        await transaction.auditOutbox.update({
          where: { id: event.id },
          data: { status: 'PROCESSING', claimedAt: new Date() },
        });
      }
      return events;
    });
  }

  async function scheduleRetry(event: OutboxEvent, error: unknown): Promise<void> {
    const retryCount = event.retryCount + 1;
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 2000);
    if (retryCount >= MAX_RETRIES) {
      await prisma.auditOutbox.update({
        where: { id: event.id },
        data: { status: 'FAILED', retryCount, claimedAt: null, lastError: message },
      });
      try {
        await producer.send({
          topic: `${event.topic}.dlq`,
          messages: [{ key: event.aggregateId, value: JSON.stringify(event.payload) }],
        });
      } catch (dlqError) {
        logger.error({ err: dlqError, eventId: event.id.toString() }, 'Failed to publish organization audit event to DLQ');
      }
      return;
    }

    await prisma.auditOutbox.update({
      where: { id: event.id },
      data: {
        status: 'PENDING',
        retryCount,
        availableAt: new Date(Date.now() + Math.min(1000 * (2 ** retryCount), 300000)),
        claimedAt: null,
        lastError: message,
      },
    });
  }

  async function runOnce(): Promise<void> {
    if (polling) return;
    polling = true;
    try {
      await connect();
      const events = await claimPendingEvents();
      for (const event of events) {
        try {
          await producer.send({
            topic: event.topic,
            messages: [{ key: event.aggregateId, value: JSON.stringify(event.payload) }],
          });
          await prisma.auditOutbox.update({
            where: { id: event.id },
            data: { status: 'PUBLISHED', publishedAt: new Date(), claimedAt: null, lastError: null },
          });
        } catch (error) {
          await scheduleRetry(event, error);
        }
      }
    } finally {
      polling = false;
    }
  }

  function start(): void {
    if (timer) return;
    timer = setInterval(() => {
      void runOnce().catch((error: unknown) => {
        connected = false;
        logger.error({ err: error }, 'Organization audit outbox relay failed');
      });
    }, pollIntervalMs);
    timer.unref();
    void runOnce().catch((error: unknown) => {
      connected = false;
      logger.error({ err: error }, 'Organization audit outbox relay failed');
    });
  }

  async function stop(): Promise<void> {
    if (timer) clearInterval(timer);
    timer = undefined;
    if (connected) await producer.disconnect();
    connected = false;
  }

  return {
    start,
    stop,
    async checkReady() {
      if (!connected) throw new Error('Kafka producer is not connected');
    },
  };
}
