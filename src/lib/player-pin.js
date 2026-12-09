import 'server-only';
import { prisma } from './prisma.js';
import { verifyPinHash } from './pin.js';
import { recordAudit } from './audit.js';

// Vérification du code PIN d'un joueur, avec blocage après trop d'essais.
// Toujours dans SA PROPRE transaction, validée avant l'opération qu'il confirme : un mauvais
// code doit rester compté même si l'opération échoue ensuite (sinon on pourrait essayer les
// 10 000 codes en faisant échouer chaque retrait).

export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 15;

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/**
 * @typedef {{ ok: true }
 *   | { ok: false, reason: 'missing' }
 *   | { ok: false, reason: 'locked', lockedUntil: Date }
 *   | { ok: false, reason: 'wrong', attemptsLeft: number }} PinCheck
 */

/**
 * Vérifie le code PIN et enregistre l'essai (transaction propre, validée tout de suite).
 *
 * @param {string} userId
 * @param {string} pin
 * @param {{ now?: Date, headers?: Pick<Headers, 'get'> }} [options]
 * @returns {Promise<PinCheck>}
 */
export function checkUserPin(userId, pin, options) {
  return prisma.$transaction((tx) => verifyUserPin(tx, userId, pin, options));
}

/**
 * Même vérification, dans une transaction fournie par l'appelant. Elle doit être dédiée à
 * cette vérification (voir plus haut) ; les tests l'utilisent dans une transaction annulée.
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {string} pin
 * @param {{ now?: Date, headers?: Pick<Headers, 'get'> }} [options]
 * @returns {Promise<PinCheck>}
 */
export async function verifyUserPin(tx, userId, pin, { now = new Date(), headers } = {}) {
  // Verrou sur la ligne : deux essais simultanés ne peuvent pas contourner le compteur.
  /** @type {{ hash: string, failedAttempts: number, lockedUntil: Date | string | null }[]} */
  const rows = await tx.$queryRaw`
    SELECT "hash", "failedAttempts", "lockedUntil" FROM "userPin" WHERE "userId" = ${userId} FOR UPDATE`;
  const row = rows[0];
  if (!row) return { ok: false, reason: 'missing' };
  // Selon le pilote, une date brute peut arriver en chaîne : on la normalise.
  const currentLock = row.lockedUntil ? new Date(row.lockedUntil) : null;
  if (currentLock && currentLock > now) return { ok: false, reason: 'locked', lockedUntil: currentLock };

  // Un blocage expiré remet le compteur à zéro.
  const attempts = currentLock ? 0 : Number(row.failedAttempts);
  if (await verifyPinHash(pin, row.hash, process.env.PIN_PEPPER ?? '')) {
    if (attempts !== 0 || currentLock) {
      await tx.userPin.update({ where: { userId }, data: { failedAttempts: 0, lockedUntil: null } });
    }
    return { ok: true };
  }

  const failedAttempts = attempts + 1;
  if (failedAttempts >= PIN_MAX_ATTEMPTS) {
    const lockedUntil = new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000);
    await tx.userPin.update({ where: { userId }, data: { failedAttempts, lockedUntil } });
    await recordAudit(tx, { actorId: userId, action: 'pin.locked', targetType: 'user', targetId: userId, headers });
    return { ok: false, reason: 'locked', lockedUntil };
  }
  await tx.userPin.update({ where: { userId }, data: { failedAttempts, lockedUntil: null } });
  return { ok: false, reason: 'wrong', attemptsLeft: PIN_MAX_ATTEMPTS - failedAttempts };
}
