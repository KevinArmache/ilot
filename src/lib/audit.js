import 'server-only';
import { toJsonValue } from './ledger/journal.js';
import { clientIp } from './request.js';

// Journal d'audit des actions sensibles (joueurs et administrateurs).
// La base refuse toute modification ou suppression (migration *_countries_players).
// Ne jamais y mettre de secret : ni mot de passe, ni code PIN, ni jeton.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Db */

/**
 * @param {Db} db
 * @param {{
 *   actorId?: string | null,
 *   action: string,
 *   targetType?: string,
 *   targetId?: string,
 *   data?: Record<string, unknown>,
 *   headers?: Pick<Headers, 'get'>,
 * }} entry
 */
export function recordAudit(db, { actorId = null, action, targetType, targetId, data = {}, headers }) {
  return db.auditLog.create({
    data: {
      actorId,
      action,
      targetType,
      targetId,
      data: /** @type {import('@prisma/client').Prisma.InputJsonObject} */ (toJsonValue(data)),
      ip: headers ? clientIp(headers) : null,
      userAgent: headers?.get('user-agent')?.slice(0, 300) ?? null,
    },
    select: { id: true },
  });
}
