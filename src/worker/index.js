// Processus worker d'Îlot (hors de Next.js) : `pnpm worker`.
// Exécute les tâches de fond via BullMQ + Redis. En J0, une seule tâche : le heartbeat.
// Imports relatifs (pas d'alias '@/') : ce fichier est lancé directement par Node.
import { Queue, Worker } from 'bullmq';
import { parseWorkerEnv } from '../lib/env.js';
import { prisma } from '../lib/prisma.js';
import { runHeartbeat } from './jobs/heartbeat.js';
import { HEARTBEAT_EVERY_MS, JOB_NAMES, QUEUE_NAMES, QUEUE_PREFIX, redisConnection } from './queues.js';

const env = parseWorkerEnv();
const connection = redisConnection(env.REDIS_URL);

const systemQueue = new Queue(QUEUE_NAMES.SYSTEM, { connection, prefix: QUEUE_PREFIX });
await systemQueue.upsertJobScheduler(
  JOB_NAMES.HEARTBEAT,
  { every: HEARTBEAT_EVERY_MS },
  { name: JOB_NAMES.HEARTBEAT, opts: { removeOnComplete: 100, removeOnFail: 500 } },
);

const systemWorker = new Worker(
  QUEUE_NAMES.SYSTEM,
  async (job) => {
    if (job.name === JOB_NAMES.HEARTBEAT) return runHeartbeat(prisma);
    throw new Error(`Unknown job: ${job.name}`);
  },
  { connection, prefix: QUEUE_PREFIX, concurrency: 1 },
);

systemWorker.on('completed', (job, result) => {
  console.info(`[worker] ${job.name} ok`, result);
});
systemWorker.on('failed', (job, error) => {
  console.error(`[worker] ${job?.name ?? 'job'} failed: ${error.message}`);
});

console.info(`[worker] started (${env.NODE_ENV}), queue "${QUEUE_NAMES.SYSTEM}"`);

// Arrêt propre : on laisse finir la tâche en cours avant de quitter.
let stopping = false;
/** @param {NodeJS.Signals} signal */
async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.info(`[worker] ${signal} received, stopping…`);
  await systemWorker.close();
  await systemQueue.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
