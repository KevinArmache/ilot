import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { prisma } from '../lib/prisma.js';
import { runHeartbeat } from './jobs/heartbeat.js';
import { JOB_NAMES, QUEUE_PREFIX, redisConnection } from './queues.js';

// Aller-retour d'une tâche BullMQ contre le Redis local (`docker compose up -d`)
// et la branche Neon development. File jetable, supprimée à la fin.
const connection = redisConnection(process.env.REDIS_URL ?? 'redis://localhost:6379');
const queueName = `system-test-${randomUUID()}`;
const queue = new Queue(queueName, { connection, prefix: QUEUE_PREFIX });
const events = new QueueEvents(queueName, { connection, prefix: QUEUE_PREFIX });
const worker = new Worker(queueName, async () => runHeartbeat(prisma), { connection, prefix: QUEUE_PREFIX });

afterAll(async () => {
  await worker.close();
  await events.close();
  await queue.obliterate({ force: true });
  await queue.close();
  await prisma.$disconnect();
});

describe('worker BullMQ', () => {
  it('exécute le heartbeat (Redis + base de données)', async () => {
    await events.waitUntilReady();
    const job = await queue.add(JOB_NAMES.HEARTBEAT, {});
    const result = await job.waitUntilFinished(events, 20_000);
    expect(result.database).toBe('ok');
  });
});
