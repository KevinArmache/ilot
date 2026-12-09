import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { addSetting } from '../settings.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { getBalances, verifyLedger } from '../ledger/balances.js';
import { emergencyUnlockJournal, unlockJournal } from '../ledger/operations.js';
import { postJournal } from '../ledger/post.js';
import { createTestProvider } from '../payments/test-provider.js';
import { applyProviderEvent, createDeposit } from '../payments/service.js';
import { runReconciliation } from '../payments/reconcile.js';
import { cancelEmergencyUnlock, createLock, getVault, requestEmergencyUnlock, settleVault } from './service.js';

// Coffre-fort sur la base (`pnpm test:db` sur PGlite). Chaque test tourne dans une transaction
// ANNULÉE. Les dates passées en `now` sont dans le passé réel : la base, qui vérifie avec sa
// propre horloge qu'aucune fin n'arrive avant l'heure, les accepte donc.

const provider = createTestProvider('vault-integration-test-secret-0123456789');

// Les réglages de la migration valent à partir de son application ; les tests remontent au
// début de 2026 : mêmes valeurs, en vigueur depuis 2025.
const PAST_SETTINGS = {
  'fees.deposit.rateBps': 200,
  'fees.withdrawal.rateBps': 200,
  'fees.emergency.rateBps': 500,
  'fees.mode': 'added',
  'vault.lockRules': { minDays: 1, maxDays: 1825, maxActiveLocks: 10 },
  'vault.emergencyDelayHours': 48,
};

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * Joueur de test en RDC (CDF, Africa/Kinshasa, UTC+1) avec 100 000 FC disponibles.
 *
 * @template T
 * @param {(tx: Tx, userId: string) => Promise<T>} run
 * @returns {Promise<T>}
 */
async function withPlayer(run) {
  /** @type {T | undefined} */
  let result;
  try {
    await prisma.$transaction(
      async (tx) => {
        for (const [key, value] of Object.entries(PAST_SETTINGS)) {
          await addSetting(tx, { key, value, validFrom: new Date('2025-01-01T00:00:00Z') });
        }
        const userId = `test-${randomUUID()}`;
        await tx.user.create({
          data: { id: userId, name: '', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() },
        });
        await saveOnboarding(
          tx,
          userId,
          {
            countryCode: 'CD',
            currencyCode: 'CDF',
            locale: 'fr',
            legalName: 'Awa Mbuyi',
            mobileMoneyNumber: '+243812345678',
            pin: '2580',
          },
          await hashPin('2580', process.env.PIN_PEPPER ?? ''),
        );
        const deposit = await createDeposit(
          { userId, amount: 100_000n, idempotencyKey: randomUUID(), provider },
          { db: tx },
        );
        await applyProviderEvent(
          'test',
          {
            eventId: randomUUID(),
            providerRef: deposit.providerRef ?? '',
            status: 'succeeded',
            amount: deposit.providerAmount,
            currency: deposit.currency,
            payload: { test: true },
          },
          { db: tx },
        );
        result = await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return /** @type {T} */ (result);
}

/**
 * @param {Tx} tx
 * @param {string} userId
 * @param {{ amount?: bigint, unlockDate: string, now: Date, idempotencyKey?: string }} input
 */
function lock(tx, userId, { amount = 50_000n, unlockDate, now, idempotencyKey = randomUUID() }) {
  return createLock({ userId, amount, unlockDate, idempotencyKey, now }, { db: tx });
}

/**
 * @param {Tx} tx
 * @param {string} kind
 */
async function platformBalance(tx, kind) {
  const account = await tx.ledgerAccount.findUnique({ where: { key: `${kind}:CDF` } });
  return account?.balance ?? 0n;
}

/**
 * @param {Tx} tx
 * @param {() => Promise<unknown>} statement
 */
async function rejects(tx, statement) {
  await tx.$executeRawUnsafe('SAVEPOINT guard');
  try {
    await statement();
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT guard');
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('statement should have been refused');
}

const january10 = new Date('2026-01-10T10:00:00Z');

describe('bloquer', () => {
  it('passe la somme du disponible au bloqué, jusqu’à minuit heure de Kinshasa', async () => {
    await withPlayer(async (tx, userId) => {
      const key = randomUUID();
      const created = await lock(tx, userId, { unlockDate: '2026-03-01', now: january10, idempotencyKey: key });
      expect(created).toMatchObject({
        amount: 50_000n,
        currency: 'CDF',
        timeZone: 'Africa/Kinshasa',
        status: 'ACTIVE',
      });
      expect(created.unlockAt.toISOString()).toBe('2026-02-28T23:00:00.000Z');
      expect(await getBalances(tx, userId, 'CDF')).toEqual({ available: 50_000n, locked: 50_000n, total: 100_000n });

      // Double envoi du formulaire : un seul blocage.
      const again = await lock(tx, userId, { unlockDate: '2026-03-01', now: january10, idempotencyKey: key });
      expect(again.id).toBe(created.id);
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ locked: 50_000n });
      expect(await tx.auditLog.count({ where: { action: 'vault.locked', targetId: created.id } })).toBe(1);

      const vault = await getVault(userId, { db: tx });
      expect(vault.locked).toBe(50_000n);
      expect(vault.next?.id).toBe(created.id);
      expect((await verifyLedger(tx)).ok).toBe(true);
    });
  });

  it('refuse aujourd’hui, le passé, trop loin, une date invalide, dans le calendrier du joueur', async () => {
    await withPlayer(async (tx, userId) => {
      // 23 h 30 UTC le 28 février : déjà le 1er mars à Kinshasa.
      const now = new Date('2026-02-28T23:30:00Z');
      await expect(lock(tx, userId, { unlockDate: '2026-03-01', now })).rejects.toMatchObject({
        code: 'date_too_soon',
      });
      await expect(lock(tx, userId, { unlockDate: '2026-02-27', now })).rejects.toMatchObject({
        code: 'date_too_soon',
      });
      await expect(lock(tx, userId, { unlockDate: '2031-03-01', now })).rejects.toMatchObject({ code: 'date_too_far' });
      await expect(lock(tx, userId, { unlockDate: '2026-02-30', now })).rejects.toMatchObject({ code: 'date_invalid' });
      const ok = await lock(tx, userId, { unlockDate: '2026-03-02', now });
      expect(ok.unlockAt.toISOString()).toBe('2026-03-01T23:00:00.000Z');
      expect(await tx.vaultLock.count({ where: { userId } })).toBe(1);
    });
  });

  it('limite le nombre de blocages actifs et refuse un montant nul', async () => {
    await withPlayer(async (tx, userId) => {
      await addSetting(tx, {
        key: 'vault.lockRules',
        value: { minDays: 1, maxDays: 1825, maxActiveLocks: 2 },
        validFrom: new Date('2025-01-01T00:00:00Z'),
      });
      await expect(lock(tx, userId, { amount: 0n, unlockDate: '2026-03-01', now: january10 })).rejects.toMatchObject({
        code: 'amount',
      });
      await lock(tx, userId, { amount: 1_000n, unlockDate: '2026-03-01', now: january10 });
      await lock(tx, userId, { amount: 1_000n, unlockDate: '2026-04-01', now: january10 });
      await expect(
        lock(tx, userId, { amount: 1_000n, unlockDate: '2026-05-01', now: january10 }),
      ).rejects.toMatchObject({ code: 'too_many_locks' });
    });
  });

  it('ne bloque pas plus que le disponible', async () => {
    await withPlayer(async (tx, userId) => {
      await expect(
        lock(tx, userId, { amount: 100_001n, unlockDate: '2026-03-01', now: january10 }),
      ).rejects.toMatchObject({ code: 'insufficient_funds' });
    });
  });
});

describe('fin à la date prévue', () => {
  it('rend la somme sans frais à minuit, heure du pays, une seule fois', async () => {
    await withPlayer(async (tx, userId) => {
      const created = await lock(tx, userId, { unlockDate: '2026-02-01', now: january10 });
      // 22 h 59 UTC le 31 janvier : encore le 31 à Kinshasa.
      expect(await settleVault({ userId, now: new Date('2026-01-31T22:59:59Z') }, { db: tx })).toMatchObject({
        released: 0,
      });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ locked: 50_000n });

      expect(await settleVault({ now: new Date('2026-01-31T23:00:00Z') }, { db: tx })).toMatchObject({ released: 1 });
      expect(await getBalances(tx, userId, 'CDF')).toEqual({ available: 100_000n, locked: 0n, total: 100_000n });
      const released = await tx.vaultLock.findUniqueOrThrow({ where: { id: created.id } });
      expect(released.status).toBe('RELEASED');
      expect(released.releasedAt?.toISOString()).toBe('2026-01-31T23:00:00.000Z');

      // Une deuxième passe ne fait rien.
      expect(await settleVault({ userId, now: new Date('2026-02-02T00:00:00Z') }, { db: tx })).toMatchObject({
        released: 0,
        executed: 0,
      });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 100_000n });
      expect(await platformBalance(tx, 'fees_emergency')).toBe(0n);
      expect((await verifyLedger(tx)).ok).toBe(true);
    });
  });
});

describe('rapprochement', () => {
  it('signale un blocage échu que la tâche de la nuit n’a pas traité', async () => {
    await withPlayer(async (tx, userId) => {
      await lock(tx, userId, { unlockDate: '2026-02-01', now: january10 });
      const now = new Date('2026-02-02T03:17:00Z');
      const alert = await runReconciliation({ provider: null, db: tx, now });
      expect(alert).toMatchObject({ ok: false, overdueLocks: 1, overdueEmergencies: 0 });
      await settleVault({ now }, { db: tx });
      expect(await runReconciliation({ provider: null, db: tx, now })).toMatchObject({ ok: true, overdueLocks: 0 });
    });
  });
});

describe('déblocage d’urgence', () => {
  it('5 % pris sur la somme, exécuté au bout de 48 h, record inchangé', async () => {
    await withPlayer(async (tx, userId) => {
      const created = await lock(tx, userId, { unlockDate: '2026-06-01', now: january10 });
      const feesBefore = await platformBalance(tx, 'fees_emergency');
      const recordBefore = (await tx.island.findUniqueOrThrow({ where: { userId } })).record;
      const key = randomUUID();
      const request = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: key, now: january10 },
        { db: tx },
      );
      expect(request).toMatchObject({
        amount: 50_000n,
        fee: 2_500n,
        released: 47_500n,
        feeRateBps: 500,
        status: 'PENDING',
      });
      expect(request.executeAt.toISOString()).toBe('2026-01-12T10:00:00.000Z');
      // Même formulaire envoyé deux fois : une seule demande.
      const again = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: key, now: january10 },
        { db: tx },
      );
      expect(again.id).toBe(request.id);
      await expect(
        requestEmergencyUnlock(
          { userId, lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
          { db: tx },
        ),
      ).rejects.toMatchObject({ code: 'already_requested' });

      // Un nouveau taux ne change pas une demande déjà faite.
      await addSetting(tx, { key: 'fees.emergency.rateBps', value: 1000, validFrom: new Date('2025-01-01T00:00:00Z') });

      expect(await settleVault({ userId, now: new Date('2026-01-12T09:59:59Z') }, { db: tx })).toMatchObject({
        executed: 0,
      });
      expect(await settleVault({ userId, now: new Date('2026-01-12T10:00:00Z') }, { db: tx })).toMatchObject({
        executed: 1,
      });
      expect(await getBalances(tx, userId, 'CDF')).toEqual({ available: 97_500n, locked: 0n, total: 97_500n });
      expect((await platformBalance(tx, 'fees_emergency')) - feesBefore).toBe(2_500n);
      expect(await tx.vaultLock.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
        status: 'EMERGENCY_RELEASED',
      });
      expect(await tx.emergencyUnlockRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
        status: 'EXECUTED',
      });
      expect((await tx.island.findUniqueOrThrow({ where: { userId } })).record).toBe(recordBefore);
      expect((await verifyLedger(tx)).ok).toBe(true);
    });
  });

  it('s’annule sans frais pendant le délai, puis peut être redemandé', async () => {
    await withPlayer(async (tx, userId) => {
      const created = await lock(tx, userId, { unlockDate: '2026-06-01', now: january10 });
      const request = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
        { db: tx },
      );
      const cancelled = await cancelEmergencyUnlock(
        { userId, requestId: request.id, now: new Date('2026-01-11T08:00:00Z') },
        { db: tx },
      );
      expect(cancelled.status).toBe('CANCELLED');
      await expect(
        cancelEmergencyUnlock({ userId, requestId: request.id, now: new Date('2026-01-11T09:00:00Z') }, { db: tx }),
      ).rejects.toMatchObject({ code: 'not_pending' });

      expect(await settleVault({ userId, now: new Date('2026-01-13T00:00:00Z') }, { db: tx })).toMatchObject({
        executed: 0,
      });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 50_000n, locked: 50_000n });

      const second = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: randomUUID(), now: new Date('2026-01-20T10:00:00Z') },
        { db: tx },
      );
      expect(second.executeAt.toISOString()).toBe('2026-01-22T10:00:00.000Z');
    });
  });

  it('un autre joueur ne peut ni demander ni annuler', async () => {
    await withPlayer(async (tx, userId) => {
      const created = await lock(tx, userId, { unlockDate: '2026-06-01', now: january10 });
      const request = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
        { db: tx },
      );
      await expect(
        requestEmergencyUnlock(
          { userId: 'someone-else', lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
          { db: tx },
        ),
      ).rejects.toMatchObject({ code: 'not_found' });
      await expect(
        cancelEmergencyUnlock({ userId: 'someone-else', requestId: request.id, now: january10 }, { db: tx }),
      ).rejects.toMatchObject({ code: 'not_found' });
    });
  });

  it('refusé quand la date prévue arrive avant la fin du délai', async () => {
    await withPlayer(async (tx, userId) => {
      // Fin le 12 janvier à minuit (Kinshasa) = 11 janvier 23 h UTC, avant la fin du délai (12 janvier 10 h).
      const created = await lock(tx, userId, { unlockDate: '2026-01-12', now: january10 });
      await expect(
        requestEmergencyUnlock(
          { userId, lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
          { db: tx },
        ),
      ).rejects.toMatchObject({ code: 'ends_sooner' });
    });
  });

  it('la fin normale l’emporte quand les deux sont dues : aucun frais', async () => {
    await withPlayer(async (tx, userId) => {
      // Fin le 13 janvier (12 janvier 23 h UTC), délai jusqu'au 12 janvier 10 h UTC.
      const created = await lock(tx, userId, { unlockDate: '2026-01-13', now: january10 });
      const request = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: randomUUID(), now: january10 },
        { db: tx },
      );
      const feesBefore = await platformBalance(tx, 'fees_emergency');
      // Personne n'est passé entre les deux échéances : la fin normale gagne.
      expect(await settleVault({ userId, now: new Date('2026-01-13T00:00:00Z') }, { db: tx })).toMatchObject({
        released: 1,
        executed: 0,
      });
      expect(await getBalances(tx, userId, 'CDF')).toMatchObject({ available: 100_000n, locked: 0n });
      expect(await platformBalance(tx, 'fees_emergency')).toBe(feesBefore);
      expect(await tx.emergencyUnlockRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({
        status: 'SUPERSEDED',
      });
    });
  });
});

describe('garde-fous de la base', () => {
  it('blocage : montant et date figés, jamais libéré avant la date, jamais effacé', async () => {
    await withPlayer(async (tx, userId) => {
      const now = new Date();
      const future = new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
      const created = await lock(tx, userId, { unlockDate: future, now });
      const { id } = created;
      expect(await rejects(tx, () => tx.$executeRaw`UPDATE "vaultLock" SET "amount" = 1 WHERE "id" = ${id}`)).toMatch(
        /fixed/,
      );
      expect(
        await rejects(tx, () => tx.$executeRaw`UPDATE "vaultLock" SET "unlockAt" = now() WHERE "id" = ${id}`),
      ).toMatch(/fixed/);
      expect(await rejects(tx, () => tx.$executeRaw`DELETE FROM "vaultLock" WHERE "id" = ${id}`)).toMatch(
        /never deleted/,
      );

      // Une vraie écriture de fin, mais avant la date : la base refuse.
      const { journalId } = await postJournal(
        tx,
        unlockJournal({ userId, currency: 'CDF', idempotencyKey: `test:${id}:early`, amount: created.amount }),
      );
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            UPDATE "vaultLock" SET "status" = 'RELEASED', "releaseJournalId" = ${journalId},
              "releasedAt" = now() WHERE "id" = ${id}`,
        ),
      ).toMatch(/not due/);
    });
  });

  it('blocage : écriture de départ exacte, fin d’urgence seulement avec une demande exécutée', async () => {
    await withPlayer(async (tx, userId) => {
      const created = await lock(tx, userId, { unlockDate: '2026-06-01', now: january10 });
      // Un blocage qui réutilise une écriture d'un autre montant : refusé.
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            INSERT INTO "vaultLock" ("id", "userId", "currency", "amount", "unlockDate", "timeZone", "unlockAt",
              "idempotencyKey", "lockJournalId", "updatedAt")
            VALUES (${randomUUID()}, ${userId}, 'CDF', 1, '2026-06-01', 'Africa/Kinshasa', '2026-05-31 23:00',
              ${randomUUID()}, ${created.lockJournalId}, now())`,
        ),
      ).toMatch(/exactly/);

      const journal = emergencyUnlockJournal({
        userId,
        currency: 'CDF',
        idempotencyKey: `test:${created.id}:sneaky`,
        quote: { amount: created.amount, fee: 0n, released: created.amount, rateBps: 0 },
      });
      const { journalId } = await postJournal(tx, journal);
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            UPDATE "vaultLock" SET "status" = 'EMERGENCY_RELEASED', "releaseJournalId" = ${journalId},
              "releasedAt" = now() WHERE "id" = ${created.id}`,
        ),
      ).toMatch(/executed request/);
    });
  });

  it('demande d’urgence : une seule en attente, pas avant le délai, statut final', async () => {
    await withPlayer(async (tx, userId) => {
      const now = new Date();
      const future = new Date(now.getTime() + 60 * 86_400_000).toISOString().slice(0, 10);
      const created = await lock(tx, userId, { unlockDate: future, now });
      const request = await requestEmergencyUnlock(
        { userId, lockId: created.id, idempotencyKey: randomUUID(), now },
        { db: tx },
      );
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            INSERT INTO "emergencyUnlockRequest" ("id", "lockId", "userId", "amount", "fee", "released",
              "feeRateBps", "executeAt", "idempotencyKey", "updatedAt")
            VALUES (${randomUUID()}, ${created.id}, ${userId}, ${created.amount}, 0, ${created.amount}, 0, now(),
              ${randomUUID()}, now())`,
        ),
      ).toMatch(/already pending/);
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "emergencyUnlockRequest" SET "fee" = 0 WHERE "id" = ${request.id}`,
        ),
      ).toMatch(/fixed/);

      const { journalId } = await postJournal(
        tx,
        emergencyUnlockJournal({
          userId,
          currency: 'CDF',
          idempotencyKey: `test:${request.id}:early`,
          quote: { amount: request.amount, fee: request.fee, released: request.released, rateBps: request.feeRateBps },
        }),
      );
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            UPDATE "emergencyUnlockRequest" SET "status" = 'EXECUTED', "journalId" = ${journalId},
              "executedAt" = now() WHERE "id" = ${request.id}`,
        ),
      ).toMatch(/not due/);
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "emergencyUnlockRequest" SET "status" = 'SUPERSEDED' WHERE "id" = ${request.id}`,
        ),
      ).toMatch(/due lock/);

      await cancelEmergencyUnlock({ userId, requestId: request.id, now }, { db: tx });
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            UPDATE "emergencyUnlockRequest" SET "status" = 'PENDING', "cancelledAt" = NULL WHERE "id" = ${request.id}`,
        ),
      ).toMatch(/final/);
      expect(
        await rejects(tx, () => tx.$executeRaw`DELETE FROM "emergencyUnlockRequest" WHERE "id" = ${request.id}`),
      ).toMatch(/never deleted/);
    });
  });
});
