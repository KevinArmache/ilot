import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prisma } from '../prisma.js';
import { hashPin } from '../pin.js';
import { saveOnboarding } from '../player.js';
import { getBalances, verifyLedger } from '../ledger/balances.js';
import { createTestProvider } from './test-provider.js';
import { applyProviderEvent, createDeposit, createWithdrawal, PaymentError, previewPayment } from './service.js';

// Compte en dollars en RDC, payé en francs (`pnpm test:db`, taux de test : 2 000 FC pour 1 $).
// Chaque test tourne dans une transaction ANNULÉE.

const provider = createTestProvider('exchange-integration-test-secret-0123456789');

class Rollback extends Error {}

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {(tx: Tx, userId: string) => Promise<void>} run
 */
async function withDollarPlayer(run) {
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
            currencyCode: 'USD',
            locale: 'fr',
            legalName: 'Awa Mbuyi',
            mobileMoneyNumber: '+243812345678',
            pin: '2580',
          },
          await hashPin('2580', process.env.PIN_PEPPER ?? ''),
        );
        await run(tx, userId);
        throw new Rollback();
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
}

/**
 * @param {Tx} tx
 * @param {{ providerRef: string | null, payAmount: bigint, payCurrency: string }} payment
 * @param {{ amount?: bigint, currency?: string }} [override]
 */
function succeed(tx, payment, { amount = payment.payAmount, currency = payment.payCurrency } = {}) {
  return applyProviderEvent(
    'test',
    {
      eventId: randomUUID(),
      providerRef: payment.providerRef ?? '',
      status: 'succeeded',
      amount,
      currency,
      payload: { test: true },
    },
    { db: tx },
  );
}

/**
 * @param {Tx} tx
 * @param {string} key
 */
async function balanceOf(tx, key) {
  return (await tx.ledgerAccount.findUnique({ where: { key }, select: { balance: true } }))?.balance ?? 0n;
}

describe('compte en dollars payé en francs', () => {
  it('dépôt de 10 $ : 20 400 FC payés, 10 $ crédités, chaque monnaie équilibrée', async () => {
    await withDollarPlayer(async (tx, userId) => {
      expect(await previewPayment({ userId, kind: 'DEPOSIT', amount: 1_000n }, { db: tx })).toMatchObject({
        providerAmount: 1_020n,
        payCurrency: 'CDF',
        payAmount: 20_400n,
      });
      const before = {
        float: await balanceOf(tx, 'partner_float:CDF'),
        fxCdf: await balanceOf(tx, 'fx_position:CDF'),
        fxUsd: await balanceOf(tx, 'fx_position:USD'),
      };
      const payment = await createDeposit(
        { userId, amount: 1_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect(payment).toMatchObject({
        currency: 'USD',
        providerAmount: 1_020n,
        ledgerAmount: 1_000n,
        payCurrency: 'CDF',
        payAmount: 20_400n,
        accountRate: 1_000_000n,
        payRate: 2_000_000_000n,
        network: null,
      });

      // Le fournisseur annonce le montant en dollars : ce n'est pas ce qui a été demandé.
      expect((await succeed(tx, payment, { amount: 1_020n, currency: 'USD' })).outcome).toBe('review');
      await tx.payment.update({ where: { id: payment.id }, data: { needsReview: false } });

      expect((await succeed(tx, payment)).outcome).toBe('applied');
      expect(await getBalances(tx, userId, 'USD')).toMatchObject({ available: 1_000n });
      expect((await balanceOf(tx, 'partner_float:CDF')) - before.float).toBe(-20_400n);
      expect((await balanceOf(tx, 'fx_position:CDF')) - before.fxCdf).toBe(20_400n);
      expect((await balanceOf(tx, 'fx_position:USD')) - before.fxUsd).toBe(-1_020n);
      expect(await verifyLedger(tx)).toMatchObject({ ok: true });
      // L'île compte en dollars : 10 $ = 2 petits paliers.
      expect(await tx.island.findUniqueOrThrow({ where: { userId }, select: { smallCount: true } })).toEqual({
        smallCount: 2,
      });
    });
  });

  it('retrait de 5 $ : 10 000 FC envoyés, la position de change les fournit', async () => {
    await withDollarPlayer(async (tx, userId) => {
      const deposit = await createDeposit(
        { userId, amount: 2_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      await succeed(tx, deposit);
      const withdrawal = await createWithdrawal(
        { userId, amount: 500n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect(withdrawal).toMatchObject({
        providerAmount: 500n,
        ledgerAmount: 510n,
        payCurrency: 'CDF',
        payAmount: 10_000n,
      });
      expect((await succeed(tx, withdrawal)).outcome).toBe('applied');
      expect(await getBalances(tx, userId, 'USD')).toMatchObject({ available: 2_000n - 510n });
      expect(await verifyLedger(tx)).toMatchObject({ ok: true });
    });
  });

  it('un opérateur en dollars de la RDC évite la conversion ; un opérateur étranger est refusé', async () => {
    await withDollarPlayer(async (tx, userId) => {
      const payment = await createDeposit(
        { userId, amount: 1_000n, idempotencyKey: randomUUID(), provider, networkCode: 'orange_cd_usd' },
        { db: tx },
      );
      expect(payment).toMatchObject({ payCurrency: 'USD', payAmount: 1_020n, network: 'orange_cd_usd' });
      await expect(
        createDeposit(
          { userId, amount: 1_000n, idempotencyKey: randomUUID(), provider, networkCode: 'orange_ci' },
          { db: tx },
        ),
      ).rejects.toBeInstanceOf(PaymentError);
      // L'opérateur choisi est mémorisé, puis proposé de nouveau.
      const needsNetwork = { ...provider, needsNetwork: true };
      const again = () =>
        createDeposit({ userId, amount: 1_000n, idempotencyKey: randomUUID(), provider: needsNetwork }, { db: tx });
      await expect(again()).resolves.toMatchObject({ network: 'orange_cd_usd', payCurrency: 'USD' });
      await tx.playerProfile.update({ where: { userId }, data: { networkCode: null } });
      await expect(again()).rejects.toMatchObject({ code: 'network_unavailable' });
    });
  });
});
