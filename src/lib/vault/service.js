import 'server-only';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { inTransaction } from '../transaction.js';
import { recordAudit } from '../audit.js';
import { getEmergencyDelayHours, getFeeConfig, getVaultRules } from '../settings.js';
import { emergencyUnlockJournal, lockJournal, unlockJournal } from '../ledger/operations.js';
import { InsufficientFundsError, postJournal } from '../ledger/post.js';
import { quoteEmergencyUnlock } from '../rules/fees.js';
import { checkLockDate, startOfLocalDay } from './dates.js';
import { queueNotification } from '../push/queue.js';

// Coffre-fort (section 3.4 du cahier des charges).
//
// - Bloquer : le montant passe du disponible au bloqué, jusqu'à minuit (heure du pays) du jour
//   choisi. L'argent bloqué ne peut ni être retiré ni servir à la boutique.
// - Fin normale : à la date prévue, sans frais. La tâche quotidienne libère les blocages
//   arrivés à leur date ; les écrans du joueur font de même pour les siens en s'ouvrant.
// - Déblocage d'urgence : 5 % pris sur la somme débloquée, exécuté après 48 h, annulable
//   jusque-là. Si la date prévue arrive pendant le délai, la fin normale l'emporte (sans frais).
//
// Ordre des verrous, partout : le blocage, puis sa demande d'urgence (pas d'interblocage).

/** @typedef {import('../transaction.js').Tx} Tx */
/** @typedef {import('../transaction.js').Db} Db */
/** @typedef {Awaited<ReturnType<typeof prisma.vaultLock.findUniqueOrThrow>>} VaultLock */
/** @typedef {Awaited<ReturnType<typeof prisma.emergencyUnlockRequest.findUniqueOrThrow>>} EmergencyUnlock */
/**
 * @typedef {'no_profile' | 'amount' | 'date_invalid' | 'date_too_soon' | 'date_too_far' | 'too_many_locks'
 *   | 'insufficient_funds' | 'not_found' | 'not_active' | 'ends_sooner' | 'already_requested'
 *   | 'not_pending' | 'conflict'} VaultErrorCode
 */

export class VaultError extends Error {
  /** @param {VaultErrorCode} code */
  constructor(code) {
    super(`vault refused: ${code}`);
    this.name = 'VaultError';
    this.code = code;
  }
}

const HOUR_MS = 3_600_000;

/**
 * Verrouille un blocage du joueur et le relit.
 *
 * @param {Tx} tx
 * @param {string} lockId
 * @param {string | null} userId null : n'importe quel joueur (tâche planifiée)
 * @returns {Promise<VaultLock | null>}
 */
async function lockForUpdate(tx, lockId, userId) {
  /** @type {{ id: string }[]} */
  const rows = userId
    ? await tx.$queryRaw`SELECT "id" FROM "vaultLock" WHERE "id" = ${lockId} AND "userId" = ${userId} FOR UPDATE`
    : await tx.$queryRaw`SELECT "id" FROM "vaultLock" WHERE "id" = ${lockId} FOR UPDATE`;
  return rows[0] ? tx.vaultLock.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
}

/**
 * Demande d'urgence en attente d'un blocage (verrouillée).
 *
 * @param {Tx} tx
 * @param {string} lockId
 * @returns {Promise<EmergencyUnlock | null>}
 */
async function pendingRequestForUpdate(tx, lockId) {
  /** @type {{ id: string }[]} */
  const rows = await tx.$queryRaw`
    SELECT "id" FROM "emergencyUnlockRequest" WHERE "lockId" = ${lockId} AND "status" = 'PENDING' FOR UPDATE`;
  return rows[0] ? tx.emergencyUnlockRequest.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
}

/**
 * @param {unknown} error
 */
function isUniqueViolation(error) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * Bloque une somme du disponible jusqu'à une date. Le code PIN doit avoir été vérifié avant.
 *
 * @param {{ userId: string, amount: bigint, unlockDate: string, idempotencyKey: string, now?: Date, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<VaultLock>}
 */
export async function createLock(
  { userId, amount, unlockDate, idempotencyKey, now = new Date(), headers },
  { db = prisma } = {},
) {
  const existing = await db.vaultLock.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.userId !== userId) throw new VaultError('conflict');
    return existing;
  }
  if (typeof amount !== 'bigint' || amount <= 0n) throw new VaultError('amount');
  try {
    return await inTransaction(db, async (tx) => {
      // Verrou du profil : deux blocages simultanés du même joueur passent l'un après l'autre.
      /** @type {{ currencyCode: string, timeZone: string }[]} */
      const rows = await tx.$queryRaw`
        SELECT p."currencyCode", c."timeZone"
        FROM "playerProfile" p JOIN "country" c ON c."code" = p."countryCode"
        WHERE p."userId" = ${userId}
        FOR UPDATE OF p`;
      const profile = rows[0];
      if (!profile) throw new VaultError('no_profile');
      const rules = await getVaultRules({ at: now, db: tx });
      const problem = checkLockDate(unlockDate, { now, timeZone: profile.timeZone, rules });
      if (problem) throw new VaultError(`date_${problem}`);
      const active = await tx.vaultLock.count({ where: { userId, status: 'ACTIVE' } });
      if (active >= rules.maxActiveLocks) throw new VaultError('too_many_locks');

      const id = randomUUID();
      const journal = lockJournal({
        userId,
        currency: profile.currencyCode,
        idempotencyKey: `vault:${id}:lock`,
        metadata: { lockId: id, unlockDate, timeZone: profile.timeZone },
        amount,
      });
      let journalId;
      try {
        ({ journalId } = await postJournal(tx, journal, { createdById: userId }));
      } catch (error) {
        if (error instanceof InsufficientFundsError) throw new VaultError('insufficient_funds');
        throw error;
      }
      const lock = await tx.vaultLock.create({
        data: {
          id,
          userId,
          currency: profile.currencyCode,
          amount,
          unlockDate: new Date(`${unlockDate}T00:00:00Z`),
          timeZone: profile.timeZone,
          unlockAt: startOfLocalDay(unlockDate, profile.timeZone),
          idempotencyKey,
          lockJournalId: journalId,
        },
      });
      await recordAudit(tx, {
        actorId: userId,
        action: 'vault.locked',
        targetType: 'vaultLock',
        targetId: id,
        data: { amount, currency: profile.currencyCode, unlockDate },
        headers,
      });
      return lock;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await db.vaultLock.findUnique({ where: { idempotencyKey } });
      if (raced?.userId === userId) return raced;
    }
    throw error;
  }
}

/**
 * Devis d'un déblocage d'urgence au taux en vigueur (affiché avant la confirmation).
 *
 * @param {bigint} amount
 * @param {{ now?: Date, db?: Db }} [options]
 */
export async function previewEmergencyUnlock(amount, { now = new Date(), db = prisma } = {}) {
  const [fees, delayHours] = await Promise.all([
    getFeeConfig({ at: now, db }),
    getEmergencyDelayHours({ at: now, db }),
  ]);
  return { ...quoteEmergencyUnlock({ amount, rateBps: fees.emergencyBps }), delayHours };
}

/**
 * Demande un déblocage d'urgence. Frais et délai sont figés à la demande. Le code PIN doit
 * avoir été vérifié avant.
 *
 * @param {{ userId: string, lockId: string, idempotencyKey: string, now?: Date, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<EmergencyUnlock>}
 */
export async function requestEmergencyUnlock(
  { userId, lockId, idempotencyKey, now = new Date(), headers },
  { db = prisma } = {},
) {
  const existing = await db.emergencyUnlockRequest.findUnique({ where: { idempotencyKey } });
  if (existing) {
    if (existing.userId !== userId) throw new VaultError('conflict');
    return existing;
  }
  try {
    return await inTransaction(db, async (tx) => {
      const lock = await lockForUpdate(tx, lockId, userId);
      if (!lock) throw new VaultError('not_found');
      if (lock.status !== 'ACTIVE') throw new VaultError('not_active');
      if (await pendingRequestForUpdate(tx, lock.id)) throw new VaultError('already_requested');
      const quote = await previewEmergencyUnlock(lock.amount, { now, db: tx });
      const executeAt = new Date(now.getTime() + quote.delayHours * HOUR_MS);
      // La date prévue arrive avant la fin du délai : la fin normale, sans frais, l'emporterait.
      if (lock.unlockAt <= executeAt) throw new VaultError('ends_sooner');
      const request = await tx.emergencyUnlockRequest.create({
        data: {
          id: randomUUID(),
          lockId: lock.id,
          userId,
          amount: quote.amount,
          fee: quote.fee,
          released: quote.released,
          feeRateBps: quote.rateBps,
          executeAt,
          idempotencyKey,
        },
      });
      await recordAudit(tx, {
        actorId: userId,
        action: 'vault.emergency_requested',
        targetType: 'vaultLock',
        targetId: lock.id,
        data: { requestId: request.id, amount: quote.amount, fee: quote.fee, rateBps: quote.rateBps, executeAt },
        headers,
      });
      return request;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await db.emergencyUnlockRequest.findUnique({ where: { idempotencyKey } });
      if (raced?.userId === userId) return raced;
    }
    throw error;
  }
}

/**
 * Annule une demande de déblocage d'urgence encore en attente (aucun frais).
 *
 * @param {{ userId: string, requestId: string, now?: Date, headers?: Pick<Headers, 'get'> }} input
 * @param {{ db?: Db }} [options]
 * @returns {Promise<EmergencyUnlock>}
 */
export async function cancelEmergencyUnlock({ userId, requestId, now = new Date(), headers }, { db = prisma } = {}) {
  const found = await db.emergencyUnlockRequest.findFirst({
    where: { id: requestId, userId },
    select: { lockId: true },
  });
  if (!found) throw new VaultError('not_found');
  return inTransaction(db, async (tx) => {
    await lockForUpdate(tx, found.lockId, userId);
    const pending = await pendingRequestForUpdate(tx, found.lockId);
    if (pending?.id !== requestId) throw new VaultError('not_pending');
    const cancelled = await tx.emergencyUnlockRequest.update({
      where: { id: requestId },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    await recordAudit(tx, {
      actorId: userId,
      action: 'vault.emergency_cancelled',
      targetType: 'vaultLock',
      targetId: found.lockId,
      data: { requestId },
      headers,
    });
    return cancelled;
  });
}

/**
 * Libère un blocage arrivé à sa date, ou exécute sa demande d'urgence arrivée au bout du délai.
 *
 * @param {Tx} tx
 * @param {string} lockId
 * @param {Date} now
 * @returns {Promise<'released' | 'executed' | null>}
 */
async function settleLock(tx, lockId, now) {
  const lock = await lockForUpdate(tx, lockId, null);
  if (!lock || lock.status !== 'ACTIVE') return null;
  const pending = await pendingRequestForUpdate(tx, lock.id);
  const base = { userId: lock.userId, currency: lock.currency };

  if (lock.unlockAt <= now) {
    const { journalId } = await postJournal(
      tx,
      unlockJournal({
        ...base,
        idempotencyKey: `vault:${lock.id}:release`,
        metadata: { lockId: lock.id },
        amount: lock.amount,
      }),
    );
    if (pending) {
      await tx.emergencyUnlockRequest.update({ where: { id: pending.id }, data: { status: 'SUPERSEDED' } });
    }
    await tx.vaultLock.update({
      where: { id: lock.id },
      data: { status: 'RELEASED', releaseJournalId: journalId, releasedAt: now },
    });
    await recordAudit(tx, {
      action: 'vault.released',
      targetType: 'vaultLock',
      targetId: lock.id,
      data: { amount: lock.amount, currency: lock.currency, supersededRequestId: pending?.id ?? null },
    });
    await queueNotification(tx, {
      userId: lock.userId,
      kind: 'vault.released',
      data: { lockId: lock.id, amount: lock.amount, currency: lock.currency },
    });
    return 'released';
  }

  if (pending && pending.executeAt <= now) {
    const { journalId } = await postJournal(
      tx,
      emergencyUnlockJournal({
        ...base,
        idempotencyKey: `vault:${lock.id}:emergency`,
        metadata: { lockId: lock.id, requestId: pending.id },
        quote: { amount: pending.amount, fee: pending.fee, released: pending.released, rateBps: pending.feeRateBps },
      }),
    );
    await tx.emergencyUnlockRequest.update({
      where: { id: pending.id },
      data: { status: 'EXECUTED', journalId, executedAt: now },
    });
    await tx.vaultLock.update({
      where: { id: lock.id },
      data: { status: 'EMERGENCY_RELEASED', releaseJournalId: journalId, releasedAt: now },
    });
    await recordAudit(tx, {
      action: 'vault.emergency_executed',
      targetType: 'vaultLock',
      targetId: lock.id,
      data: { requestId: pending.id, amount: pending.amount, fee: pending.fee, currency: lock.currency },
    });
    await queueNotification(tx, {
      userId: lock.userId,
      kind: 'vault.emergency_executed',
      data: { lockId: lock.id, amount: pending.released, fee: pending.fee, currency: lock.currency },
    });
    return 'executed';
  }
  return null;
}

/**
 * Traite les blocages dus : fins à la date prévue et déblocages d'urgence au bout du délai.
 * Un blocage par transaction : une erreur n'empêche pas les autres d'avancer.
 *
 * @param {{ userId?: string, now?: Date, limit?: number }} [input]
 * @param {{ db?: Db }} [options]
 * @returns {Promise<{ released: number, executed: number, failed: number }>}
 */
export async function settleVault({ userId, now = new Date(), limit = 200 } = {}, { db = prisma } = {}) {
  const due = await db.vaultLock.findMany({
    where: {
      status: 'ACTIVE',
      ...(userId ? { userId } : {}),
      OR: [{ unlockAt: { lte: now } }, { emergencyUnlocks: { some: { status: 'PENDING', executeAt: { lte: now } } } }],
    },
    orderBy: { unlockAt: 'asc' },
    take: limit,
    select: { id: true },
  });
  const result = { released: 0, executed: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const outcome = await inTransaction(db, (tx) => settleLock(tx, id, now));
      if (outcome) result[outcome] += 1;
    } catch (error) {
      // Par exemple une horloge du serveur en avance sur celle de la base : on réessaiera.
      if (!('$transaction' in db)) throw error;
      result.failed += 1;
      console.error(`[vault] settle ${id} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  return result;
}

/**
 * Coffre-fort d'un joueur : blocages actifs (avec leur demande d'urgence en attente) et
 * derniers blocages terminés.
 *
 * @param {string} userId
 * @param {{ db?: Db, historyLimit?: number }} [options]
 */
export async function getVault(userId, { db = prisma, historyLimit = 10 } = {}) {
  const [active, history] = await Promise.all([
    db.vaultLock.findMany({
      where: { userId, status: 'ACTIVE' },
      orderBy: { unlockAt: 'asc' },
      include: { emergencyUnlocks: { where: { status: 'PENDING' }, take: 1 } },
    }),
    db.vaultLock.findMany({
      where: { userId, status: { not: 'ACTIVE' } },
      orderBy: { releasedAt: 'desc' },
      take: historyLimit,
      include: { emergencyUnlocks: { where: { status: 'EXECUTED' }, take: 1 } },
    }),
  ]);
  const locked = active.reduce((sum, lock) => sum + lock.amount, 0n);
  return {
    active: active.map(({ emergencyUnlocks, ...lock }) => ({ ...lock, pending: emergencyUnlocks[0] ?? null })),
    history: history.map(({ emergencyUnlocks, ...lock }) => ({ ...lock, emergency: emergencyUnlocks[0] ?? null })),
    locked,
    next: active[0] ?? null,
  };
}
