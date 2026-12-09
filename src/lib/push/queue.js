import { toJsonValue } from '../ledger/journal.js';

// File des notifications (outbox) : une notification s'écrit dans la MÊME transaction que
// l'opération qu'elle annonce. Si l'opération est annulée, la notification aussi ; si elle est
// validée, la notification partira, même après une panne (src/lib/push/deliver.js).

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @typedef {'deposit.succeeded' | 'withdrawal.succeeded' | 'withdrawal.failed' | 'vault.released'
 *   | 'vault.emergency_executed'} NotificationKind
 */

/**
 * @param {Tx} tx
 * @param {{ userId: string, kind: NotificationKind, data?: Record<string, unknown> }} notification
 */
export function queueNotification(tx, { userId, kind, data = {} }) {
  return tx.notification.create({
    data: {
      userId,
      kind,
      data: /** @type {import('@prisma/client').Prisma.InputJsonObject} */ (toJsonValue(data)),
    },
    select: { id: true },
  });
}
