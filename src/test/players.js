import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { hashPin } from '@/lib/pin';
import { saveOnboarding } from '@/lib/player';
import { createTestProvider } from '@/lib/payments/test-provider';
import { applyProviderEvent, createDeposit } from '@/lib/payments/service';

// Joueurs de test pour les tests de la base (`pnpm test:db`) : chaque test tourne dans une
// transaction ANNULÉE à la fin, puisque les écritures du ledger ne s'effacent pas.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

const provider = createTestProvider('players-test-helper-secret-0123456789');

class Rollback extends Error {}

/**
 * Dépôt réussi (prestataire de test), frais ajoutés : `amount` crédité.
 *
 * @param {Tx} tx
 * @param {string} userId
 * @param {bigint} amount
 */
export async function deposit(tx, userId, amount) {
  const payment = await createDeposit({ userId, amount, idempotencyKey: randomUUID(), provider }, { db: tx });
  await applyProviderEvent(
    'test',
    {
      eventId: randomUUID(),
      providerRef: payment.providerRef ?? '',
      status: 'succeeded',
      amount: payment.providerAmount,
      currency: payment.currency,
      payload: { test: true },
    },
    { db: tx },
  );
}

/**
 * Joueur en RDC (francs congolais), code PIN 2580.
 *
 * @param {Tx} tx
 */
export async function createPlayer(tx) {
  const userId = `test-${randomUUID()}`;
  await tx.user.create({ data: { id: userId, name: '', email: `${userId}@test.ilot.invalid`, updatedAt: new Date() } });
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
  return userId;
}

/**
 * Joueur de test qui a déjà déposé `amount`, dans une transaction annulée à la fin.
 *
 * @param {bigint} amount
 * @param {(tx: Tx, userId: string) => Promise<void>} run
 */
export async function withPlayer(amount, run) {
  try {
    await prisma.$transaction(
      async (tx) => {
        const userId = await createPlayer(tx);
        if (amount > 0n) await deposit(tx, userId, amount);
        await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

/**
 * Message d'erreur d'une instruction que la base doit refuser (dans un point de reprise, pour
 * que la transaction du test continue).
 *
 * @param {Tx} tx
 * @param {() => Promise<unknown>} statement
 */
export async function rejects(tx, statement) {
  await tx.$executeRawUnsafe('SAVEPOINT guard');
  try {
    await statement();
  } catch (error) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT guard');
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('statement should have been refused');
}
