import 'server-only';
import { prisma } from '../prisma.js';
import { GATE_EVENTS } from './gates.js';

/**
 * Appareils passés à chaque porte sur les derniers jours (mesure des abandons, section 9.7).
 *
 * @param {{ days?: number, now?: Date, db?: import('../transaction.js').Db }} [options]
 * @returns {Promise<{ event: import('./gates.js').GateEventName, devices: number }[]>}
 */
export async function countGateEvents({ days = 30, now = new Date(), db = prisma } = {}) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await db.gateEvent.groupBy({ by: ['event'], where: { createdAt: { gte: since } }, _count: true });
  const counts = new Map(rows.map((row) => [row.event, row._count]));
  return GATE_EVENTS.map((event) => ({ event, devices: counts.get(event) ?? 0 }));
}
