import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { addSetting } from '../settings.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { ACCOUNT_KINDS } from '../ledger/accounts.js';
import { getBalances, verifyLedger } from '../ledger/balances.js';
import { createTestProvider, signTestEvent } from './test-provider.js';
import { runReconciliation } from './reconcile.js';
import {
  applyProviderEvent,
  createDeposit,
  createWithdrawal,
  PaymentError,
  refreshPayment,
  refreshStalePayments,
} from './service.js';

// Paiements de bout en bout sur la base (`pnpm test:db` sur PGlite, ou `pnpm test:integration`
// une fois la migration *_payments appliquée). Chaque test tourne dans une transaction ANNULÉE.

const SECRET = 'payments-integration-test-secret-0123456789';
const provider = createTestProvider(SECRET);

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * Joueur de test en RDC (CDF), avec son profil, son île et son code PIN.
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
 * @param {'added' | 'deducted'} mode
 */
async function setFeeMode(tx, mode) {
  // Plus récent que la valeur de la migration : il s'applique aux paiements créés ensuite.
  await addSetting(tx, { key: 'fees.mode', value: mode, validFrom: new Date() });
}

/**
 * Notification du fournisseur pour un paiement.
 *
 * @param {{ providerRef: string | null, providerAmount: bigint, currency: string }} payment
 * @param {'succeeded' | 'failed'} status
 * @param {{ eventId?: string, amount?: bigint }} [overrides]
 * @returns {import('./provider.js').ProviderEvent}
 */
function eventFor(payment, status, { eventId = randomUUID(), amount = payment.providerAmount } = {}) {
  return {
    eventId,
    providerRef: payment.providerRef ?? '',
    status,
    amount,
    currency: payment.currency,
    payload: { test: true },
  };
}

/**
 * @param {Tx} tx
 * @param {string} kind
 */
async function platformBalance(tx, kind) {
  const account = await tx.ledgerAccount.findUnique({ where: { key: `${kind.toLowerCase()}:CDF` } });
  return account?.balance ?? 0n;
}

/**
 * Dépôt réussi (frais ajoutés par défaut) pour donner un solde au joueur.
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {bigint} amount
 */
async function fund(tx, userId, amount) {
  const deposit = await createDeposit({ userId, amount, idempotencyKey: randomUUID(), provider }, { db: tx });
  await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx });
}

describe('dépôts', () => {
  it('frais ajoutés : 100 000 FC crédités pour 102 000 FC payés, record à jour', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 100_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect(deposit).toMatchObject({
        status: 'PENDING',
        providerRef: `test_in_${deposit.id}`,
        providerAmount: 102_000n,
        ledgerAmount: 100_000n,
        fee: 2_000n,
        feeMode: 'added',
      });
      // Rien n'est crédité avant la confirmation.
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(0n);

      expect(await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx })).toMatchObject({
        outcome: 'applied',
      });
      expect(await getBalances(tx, userId, 'CDF')).toEqual({ available: 100_000n, locked: 0n, total: 100_000n });
      expect(await platformBalance(tx, ACCOUNT_KINDS.FEES_DEPOSIT)).toBe(2_000n);
      expect(await platformBalance(tx, ACCOUNT_KINDS.PARTNER_FLOAT)).toBe(-102_000n);
      expect((await tx.island.findUniqueOrThrow({ where: { userId } })).record).toBe(100_000n);
      expect(await tx.payment.findUniqueOrThrow({ where: { id: deposit.id } })).toMatchObject({
        status: 'SUCCEEDED',
      });
      expect((await verifyLedger(tx)).ok).toBe(true);
    });
  });

  it('frais déduits : un dépôt test crédite 98 %', async () => {
    await withPlayer(async (tx, userId) => {
      await setFeeMode(tx, 'deducted');
      const deposit = await createDeposit(
        { userId, amount: 100_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(98_000n);
      expect(deposit).toMatchObject({ providerAmount: 100_000n, ledgerAmount: 98_000n, feeMode: 'deducted' });
    });
  });

  it('la même notification envoyée deux fois ne crédite qu’une fois', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 50_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const event = eventFor(deposit, 'succeeded', { eventId: 'evt-twice' });
      expect((await applyProviderEvent('test', event, { db: tx })).outcome).toBe('applied');
      expect((await applyProviderEvent('test', event, { db: tx })).outcome).toBe('duplicate');
      // Une autre notification de réussite pour le même paiement ne crédite pas non plus.
      expect((await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx })).outcome).toBe('ignored');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(50_000n);
      expect(await tx.paymentEvent.count({ where: { paymentId: deposit.id } })).toBe(2);
    });
  });

  it('une notification signée passe par la vérification de signature', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const { body, headers } = signTestEvent(
        {
          eventId: 'evt-signed',
          providerRef: deposit.providerRef ?? '',
          status: 'succeeded',
          amount: deposit.providerAmount.toString(),
          currency: 'CDF',
        },
        SECRET,
      );
      const event = provider.parseWebhook({ headers, body });
      if (!event) throw new Error('event expected');
      expect((await applyProviderEvent('test', event, { db: tx })).outcome).toBe('applied');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);
    });
  });

  it('un montant différent n’est jamais crédité : paiement à vérifier', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 100_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const result = await applyProviderEvent('test', eventFor(deposit, 'succeeded', { amount: 1_000_000n }), {
        db: tx,
      });
      expect(result.outcome).toBe('review');
      expect(await tx.payment.findUniqueOrThrow({ where: { id: deposit.id } })).toMatchObject({
        status: 'PENDING',
        needsReview: true,
      });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(0n);
    });
  });

  it('une notification pour un paiement inconnu est gardée et signalée', async () => {
    await withPlayer(async (tx) => {
      const result = await applyProviderEvent(
        'test',
        {
          eventId: 'evt-unknown',
          providerRef: 'test_in_nope',
          status: 'succeeded',
          amount: 1n,
          currency: 'CDF',
          payload: {},
        },
        { db: tx },
      );
      expect(result).toEqual({ outcome: 'review', paymentId: null });
      expect(
        await tx.paymentEvent.findUnique({ where: { provider_eventId: { provider: 'test', eventId: 'evt-unknown' } } }),
      ).toMatchObject({ outcome: 'review', paymentId: null });
    });
  });

  it('un échec ferme le dépôt sans rien créditer', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 20_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect((await applyProviderEvent('test', eventFor(deposit, 'failed'), { db: tx })).outcome).toBe('applied');
      expect(await tx.payment.findUniqueOrThrow({ where: { id: deposit.id } })).toMatchObject({ status: 'FAILED' });
      // Une réussite annoncée ensuite ne crédite pas automatiquement.
      expect((await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx })).outcome).toBe('review');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(0n);
    });
  });

  it('un dépôt expiré se crédite quand même si la confirmation arrive en retard', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 30_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const later = new Date(deposit.expiresAt.getTime() + 1_000);
      expect(await refreshStalePayments({ provider, db: tx, now: later })).toMatchObject({ expired: 1 });
      expect(await tx.payment.findUniqueOrThrow({ where: { id: deposit.id } })).toMatchObject({ status: 'EXPIRED' });
      expect((await applyProviderEvent('test', eventFor(deposit, 'succeeded'), { db: tx })).outcome).toBe('applied');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(30_000n);
    });
  });

  it('un double envoi du formulaire ne crée qu’un dépôt', async () => {
    await withPlayer(async (tx, userId) => {
      const idempotencyKey = randomUUID();
      const first = await createDeposit({ userId, amount: 10_000n, idempotencyKey, provider }, { db: tx });
      const second = await createDeposit({ userId, amount: 10_000n, idempotencyKey, provider }, { db: tx });
      expect(second.id).toBe(first.id);
      expect(await tx.payment.count({ where: { userId } })).toBe(1);
    });
  });

  it('les plafonds de l’opération sont appliqués', async () => {
    await withPlayer(async (tx, userId) => {
      const attempt = (/** @type {bigint} */ amount) =>
        createDeposit({ userId, amount, idempotencyKey: randomUUID(), provider }, { db: tx });
      // 1 $ et 500 $ au taux de test (2 000 FC pour 1 $).
      await expect(attempt(1_999n)).rejects.toMatchObject({ code: 'limit_min', bound: 2_000n });
      await expect(attempt(1_000_001n)).rejects.toMatchObject({ code: 'limit_max', bound: 1_000_000n });
      expect(await tx.payment.count({ where: { userId } })).toBe(0);
    });
  });

  it('une panne du fournisseur fait échouer le dépôt proprement', async () => {
    await withPlayer(async (tx, userId) => {
      const broken = {
        ...provider,
        createCollection: async () => {
          throw new Error('timeout');
        },
      };
      await expect(
        createDeposit({ userId, amount: 10_000n, idempotencyKey: 'broken', provider: broken }, { db: tx }),
      ).rejects.toBeInstanceOf(PaymentError);
      expect(await tx.payment.findUniqueOrThrow({ where: { idempotencyKey: 'broken' } })).toMatchObject({
        status: 'FAILED',
        failureReason: 'provider_error',
      });
    });
  });
});

describe('retraits', () => {
  it('le montant est mis de côté, puis réglé à la confirmation', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 100_000n);
      const withdrawal = await createWithdrawal(
        { userId, amount: 50_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect(withdrawal).toMatchObject({ status: 'PENDING', ledgerAmount: 51_000n, providerAmount: 50_000n });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(49_000n);
      expect(await platformBalance(tx, ACCOUNT_KINDS.IN_TRANSIT)).toBe(51_000n);

      expect((await applyProviderEvent('test', eventFor(withdrawal, 'succeeded'), { db: tx })).outcome).toBe('applied');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(49_000n);
      expect(await platformBalance(tx, ACCOUNT_KINDS.IN_TRANSIT)).toBe(0n);
      expect(await platformBalance(tx, ACCOUNT_KINDS.FEES_WITHDRAWAL)).toBe(1_000n);
      // 102 000 entrés, 50 000 sortis : 52 000 restent chez le partenaire.
      expect(await platformBalance(tx, ACCOUNT_KINDS.PARTNER_FLOAT)).toBe(-52_000n);
      // Un retrait ne fait jamais baisser le record.
      expect((await tx.island.findUniqueOrThrow({ where: { userId } })).record).toBe(100_000n);
      expect((await verifyLedger(tx)).ok).toBe(true);
    });
  });

  it('un échec confirmé rend le montant au joueur', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 100_000n);
      const withdrawal = await createWithdrawal(
        { userId, amount: 50_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      await applyProviderEvent('test', eventFor(withdrawal, 'failed'), { db: tx });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(100_000n);
      expect(await platformBalance(tx, ACCOUNT_KINDS.IN_TRANSIT)).toBe(0n);
      const stored = await tx.payment.findUniqueOrThrow({ where: { id: withdrawal.id } });
      expect(stored.status).toBe('FAILED');
      expect(stored.settleJournalId).toBeTruthy();
    });
  });

  it('un retrait sans réponse n’est jamais rendu tout seul : il est signalé', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 100_000n);
      const withdrawal = await createWithdrawal(
        { userId, amount: 50_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const later = new Date(withdrawal.expiresAt.getTime() + 1_000);
      expect(await refreshPayment(withdrawal.id, { provider, db: tx, now: later })).toBe('review');
      expect(await tx.payment.findUniqueOrThrow({ where: { id: withdrawal.id } })).toMatchObject({
        status: 'PENDING',
        needsReview: true,
      });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(49_000n);
    });
  });

  it('impossible de retirer plus que le disponible', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 10_000n);
      await expect(
        createWithdrawal({ userId, amount: 10_000n, idempotencyKey: randomUUID(), provider }, { db: tx }),
      ).rejects.toMatchObject({ code: 'insufficient_funds' });
      expect(await tx.payment.count({ where: { userId, kind: 'WITHDRAWAL' } })).toBe(0);
    });
  });

  it('une panne du fournisseur rend le montant mis de côté', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 100_000n);
      const broken = {
        ...provider,
        createPayout: async () => {
          throw new Error('down');
        },
      };
      await expect(
        createWithdrawal({ userId, amount: 50_000n, idempotencyKey: randomUUID(), provider: broken }, { db: tx }),
      ).rejects.toMatchObject({ code: 'provider_unavailable' });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(100_000n);
    });
  });
});

describe('garde-fous de la base', () => {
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

  it('montants figés, transitions contrôlées, aucune suppression', async () => {
    await withPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      const { id } = deposit;
      expect(await rejects(tx, () => tx.$executeRaw`UPDATE "payment" SET "amount" = 1 WHERE "id" = ${id}`)).toMatch(
        /fixed at creation/,
      );
      // Réussi sans écriture au ledger : refusé. Sans date de réussite non plus.
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`UPDATE "payment" SET "status" = 'SUCCEEDED', "completedAt" = now() WHERE "id" = ${id}`,
        ),
      ).toMatch(/payment_settle_check/);
      expect(
        await rejects(tx, () => tx.$executeRaw`UPDATE "payment" SET "status" = 'FAILED' WHERE "id" = ${id}`),
      ).toMatch(/payment_completed_check/);
      expect(
        await rejects(tx, () => tx.$executeRaw`UPDATE "payment" SET "status" = 'CREATED' WHERE "id" = ${id}`),
      ).toMatch(/not allowed/);
      expect(await rejects(tx, () => tx.$executeRaw`DELETE FROM "payment" WHERE "id" = ${id}`)).toMatch(
        /never deleted/,
      );
      // Un paiement ne peut pas naître déjà réussi.
      expect(
        await rejects(
          tx,
          () => tx.$executeRaw`
            INSERT INTO "payment" ("id", "userId", "kind", "status", "provider", "currency", "amount", "fee",
              "providerAmount", "ledgerAmount", "feeRateBps", "feeMode", "mobileMoneyNumber", "idempotencyKey",
              "expiresAt", "updatedAt")
            VALUES (${randomUUID()}, ${userId}, 'DEPOSIT', 'SUCCEEDED', 'test', 'CDF', 100, 2, 102, 100, 200,
              'added', '+243812345678', ${randomUUID()}, now(), now())`,
        ),
      ).toMatch(/starts as CREATED or PENDING/);
    });
  });

  it('le record de l’île ne baisse jamais', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 20_000n);
      expect(await rejects(tx, () => tx.island.update({ where: { userId }, data: { record: 0n } }))).toMatch(
        /never decreases/,
      );
    });
  });
});

describe('rapprochement', () => {
  it('sans écart : ok, inscrit au journal ; un paiement à vérifier déclenche une alerte', async () => {
    await withPlayer(async (tx, userId) => {
      await fund(tx, userId, 50_000n);
      const clean = await runReconciliation({ provider, db: tx });
      expect(clean).toMatchObject({ ok: true, ledgerOk: true, needsReview: 0 });

      const deposit = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      await applyProviderEvent('test', eventFor(deposit, 'succeeded', { amount: 1n }), { db: tx });
      const alert = await runReconciliation({ provider, db: tx });
      expect(alert).toMatchObject({ ok: false, ledgerOk: true, needsReview: 1 });
      const last = await tx.auditLog.findFirstOrThrow({
        where: { action: { startsWith: 'reconciliation.' } },
        orderBy: { id: 'desc' },
      });
      expect(last.action).toBe('reconciliation.alert');
    });
  });
});
