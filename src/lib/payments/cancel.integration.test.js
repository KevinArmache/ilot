import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { withPlayer } from '@/test/players';
import { getBalances } from '../ledger/balances.js';
import { ProviderRequestError } from './provider.js';
import { createTestProvider } from './test-provider.js';
import { applyProviderEvent, cancelDeposit, createDeposit, createWithdrawal } from './service.js';
import { CANCELLED_BY_PLAYER, displayStatus } from './status.js';

// Annulation d'un dépôt par le joueur (`pnpm test:db`) : jamais d'argent perdu, ni pour le joueur
// ni pour Îlot. Chaque test tourne dans une transaction ANNULÉE.

/** @typedef {import('./provider.js').PaymentProvider} PaymentProvider */
/** @typedef {{ status: import('./provider.js').ProviderStatus, amount: bigint, currency: string }} StatusAnswer */

const base = createTestProvider('cancel-test-secret-0123456789abcdef0123');

/**
 * Fournisseur dont la page de paiement s'ouvre (ou ne répond pas), et dont le statut est fixé.
 *
 * @param {{ start?: 'ok' | 'cut', status?: () => Promise<StatusAnswer | null> }} [options]
 * @returns {PaymentProvider}
 */
function provider({ start = 'ok', status = async () => null } = {}) {
  let count = 0;
  const begin = async () => {
    if (start === 'cut') throw new ProviderRequestError('SasPay unreachable', { code: 'network', ambiguous: true });
    count += 1;
    return { providerRef: `sp_${count}`, checkoutUrl: `https://pay.example.com/c/${count}` };
  };
  return { ...base, id: 'test', createCollection: begin, createPayout: begin, getStatus: status };
}

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} userId
 * @param {PaymentProvider} saspay
 */
async function startDeposit(tx, userId, saspay) {
  return createDeposit({ userId, amount: 10_000n, idempotencyKey: randomUUID(), provider: saspay }, { db: tx });
}

describe('annuler un dépôt', () => {
  it('ferme un dépôt pas encore payé ; payé quand même plus tard, il est crédité', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const saspay = provider({ status: async () => ({ status: 'pending', amount: 0n, currency: 'CDF' }) });
      const payment = await startDeposit(tx, userId, saspay);
      expect(payment.status).toBe('PENDING');

      expect(await cancelDeposit(payment.id, { userId, provider: saspay, db: tx })).toBe('cancelled');
      const cancelled = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(cancelled).toMatchObject({ status: 'EXPIRED', failureReason: CANCELLED_BY_PLAYER });
      expect(displayStatus(cancelled)).toBe('CANCELLED');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(0n);
      // Déjà fermé : une seconde annulation ne change rien.
      expect(await cancelDeposit(payment.id, { userId, provider: saspay, db: tx })).toBe('refused');

      // La page de paiement était restée ouverte et le joueur a payé : l'argent est à lui.
      const { outcome } = await applyProviderEvent(
        'test',
        {
          eventId: 'late-1',
          providerRef: 'sp_1',
          status: 'succeeded',
          amount: payment.payAmount,
          currency: 'CDF',
          payload: {},
        },
        { db: tx },
      );
      expect(outcome).toBe('applied');
      const paid = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(displayStatus(paid)).toBe('SUCCEEDED');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);
    });
  });

  it('un dépôt déjà payé chez l’opérateur est crédité, pas annulé', async () => {
    await withPlayer(0n, async (tx, userId) => {
      /** @type {bigint} */
      let paidAmount = 0n;
      const saspay = provider({ status: async () => ({ status: 'succeeded', amount: paidAmount, currency: 'CDF' }) });
      const payment = await startDeposit(tx, userId, saspay);
      paidAmount = payment.payAmount;

      expect(await cancelDeposit(payment.id, { userId, provider: saspay, db: tx })).toBe('settled');
      expect((await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('SUCCEEDED');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);
    });
  });

  it('sans réponse de l’opérateur, l’annulation passe quand même', async () => {
    await withPlayer(0n, async (tx, userId) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const saspay = provider({
        status: async () => {
          throw new ProviderRequestError('timeout', { code: 'network', ambiguous: true });
        },
      });
      const payment = await startDeposit(tx, userId, saspay);
      expect(await cancelDeposit(payment.id, { userId, provider: saspay, db: tx })).toBe('cancelled');
      expect((await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('EXPIRED');
    });
  });

  it('un dépôt resté en préparation (coupure) se ferme', async () => {
    await withPlayer(0n, async (tx, userId) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const saspay = provider({ start: 'cut' });
      const payment = await startDeposit(tx, userId, saspay);
      expect(payment.status).toBe('CREATED');
      expect(await cancelDeposit(payment.id, { userId, provider: saspay, db: tx })).toBe('cancelled');
      const cancelled = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(cancelled).toMatchObject({ status: 'FAILED', failureReason: CANCELLED_BY_PLAYER });
      expect(displayStatus(cancelled)).toBe('CANCELLED');
    });
  });

  it('refuse un retrait, le dépôt d’un autre joueur et un paiement que l’équipe vérifie', async () => {
    await withPlayer(100_000n, async (tx, userId) => {
      const saspay = { ...provider(), supportsPayouts: true };
      const withdrawal = await createWithdrawal(
        { userId, amount: 20_000n, idempotencyKey: randomUUID(), provider: saspay },
        { db: tx },
      );
      expect(await cancelDeposit(withdrawal.id, { userId, provider: saspay, db: tx })).toBe('refused');
      expect((await tx.payment.findUniqueOrThrow({ where: { id: withdrawal.id } })).status).toBe(withdrawal.status);

      const deposit = await startDeposit(tx, userId, saspay);
      expect(await cancelDeposit(deposit.id, { userId: randomUUID(), provider: saspay, db: tx })).toBe('refused');

      await tx.payment.update({ where: { id: deposit.id }, data: { needsReview: true } });
      expect(await cancelDeposit(deposit.id, { userId, provider: saspay, db: tx })).toBe('refused');
      expect((await tx.payment.findUniqueOrThrow({ where: { id: deposit.id } })).status).toBe('PENDING');
    });
  });
});
