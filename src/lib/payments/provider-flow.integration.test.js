import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { withPlayer } from '@/test/players';
import { getBalances } from '../ledger/balances.js';
import { ProviderRequestError } from './provider.js';
import { createTestProvider } from './test-provider.js';
import { applyProviderEvent, createDeposit, createWithdrawal, PaymentError, refreshPayment } from './service.js';

// Échanges avec un fournisseur qui demande l'opérateur, comme SasPay (`pnpm test:db`) : coupures
// sans perte d'argent, refus clairs, montants décimaux, opérateur mémorisé.
// Chaque test tourne dans une transaction ANNULÉE.

/** @typedef {import('./provider.js').PaymentProvider} PaymentProvider */

const base = createTestProvider('provider-flow-test-secret-0123456789abcdef');

/**
 * Fournisseur scripté : chaque appel prend la réponse suivante de la liste.
 *
 * @param {Array<import('./provider.js').ProviderStart | Error>} answers
 * @returns {PaymentProvider & { calls: import('./provider.js').PaymentRequest[] }}
 */
function scripted(answers) {
  /** @type {import('./provider.js').PaymentRequest[]} */
  const calls = [];
  const next = async (/** @type {import('./provider.js').PaymentRequest} */ request) => {
    calls.push(request);
    const answer = answers.shift();
    if (!answer) throw new Error('no scripted answer left');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { ...base, id: 'test', needsNetwork: true, createCollection: next, createPayout: next, calls };
}

const cut = () => new ProviderRequestError('SasPay unreachable', { code: 'network', ambiguous: true });

describe('fournisseur avec opérateur', () => {
  it('envoie l’opérateur, le montant réel, le client ; mémorise l’opérateur ; garde la page de l’opérateur', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const provider = scripted([{ providerRef: 'sp_1', checkoutUrl: 'https://pay.example.com/c/1' }]);
      const payment = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider, networkCode: 'vodacom_cd', otp: '4321' },
        { db: tx },
      );
      expect(payment).toMatchObject({
        status: 'PENDING',
        providerRef: 'sp_1',
        checkoutUrl: 'https://pay.example.com/c/1',
        network: 'vodacom_cd',
      });
      expect(provider.calls[0]).toMatchObject({
        paymentId: payment.id,
        amount: 10_200n,
        currency: 'CDF',
        decimals: 0,
        phoneNumber: '+243812345678',
        network: { code: 'vodacom_cd', providerCountry: 'CD' },
        customer: { email: `${userId}@test.ilot.invalid`, legalName: 'Awa Mbuyi' },
        otp: '4321',
      });
      expect((await tx.playerProfile.findUniqueOrThrow({ where: { userId } })).networkCode).toBe('vodacom_cd');
    });
  });

  it('sans opérateur, le dépôt est refusé avant tout appel', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const provider = scripted([]);
      await expect(
        createDeposit({ userId, amount: 10_000n, idempotencyKey: randomUUID(), provider }, { db: tx }),
      ).rejects.toMatchObject({ code: 'network_unavailable' });
      expect(provider.calls).toHaveLength(0);
    });
  });

  it('une coupure laisse le dépôt en préparation, puis la même demande est refaite', async () => {
    await withPlayer(0n, async (tx, userId) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const provider = scripted([cut(), cut(), { providerRef: 'sp_2' }]);
      const payment = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider, networkCode: 'orange_cd' },
        { db: tx },
      );
      // Un essai immédiat, puis le paiement attend : rien n'est annulé à l'aveugle.
      expect(payment).toMatchObject({ status: 'CREATED', providerRef: null });
      expect(provider.calls).toHaveLength(2);

      expect(await refreshPayment(payment.id, { provider, db: tx })).toBe('unchanged');
      expect(await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
        status: 'PENDING',
        providerRef: 'sp_2',
      });
      // Même identifiant à chaque essai : c'est la clé d'idempotence chez le fournisseur.
      expect(new Set(provider.calls.map((call) => call.paymentId))).toEqual(new Set([payment.id]));
    });
  });

  it('un dépôt avec code à usage unique n’est jamais refait sans le code', async () => {
    await withPlayer(0n, async (tx, userId) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await tx.paymentNetwork.update({ where: { code: 'orange_cd' }, data: { otpRequired: true } });
      const provider = scripted([cut(), cut()]);
      const payment = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider, networkCode: 'orange_cd', otp: '1234' },
        { db: tx },
      );
      expect(await refreshPayment(payment.id, { provider, db: tx })).toBe('unchanged');
      expect(provider.calls).toHaveLength(2);
      // À l'expiration, le dépôt jamais commencé se ferme.
      const later = new Date(payment.expiresAt.getTime() + 1_000);
      expect(await refreshPayment(payment.id, { provider, db: tx, now: later })).toBe('expired');
      expect((await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('FAILED');
    });
  });

  it('un refus clair ferme le dépôt avec le code du fournisseur', async () => {
    await withPlayer(0n, async (tx, userId) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const provider = scripted([new ProviderRequestError('otp', { code: 'prepayment_otp_missing' })]);
      const idempotencyKey = randomUUID();
      const attempt = createDeposit(
        { userId, amount: 10_000n, idempotencyKey, provider, networkCode: 'orange_cd' },
        { db: tx },
      );
      await expect(attempt).rejects.toBeInstanceOf(PaymentError);
      await expect(attempt).rejects.toMatchObject({ code: 'provider_refused', reason: 'prepayment_otp_missing' });
      expect(await tx.payment.findUniqueOrThrow({ where: { idempotencyKey } })).toMatchObject({
        status: 'FAILED',
        failureReason: 'prepayment_otp_missing',
      });
    });
  });

  it('un retrait coupé garde son montant de côté, est refait, puis signalé s’il reste sans réponse', async () => {
    await withPlayer(100_000n, async (tx, userId) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const provider = scripted([cut(), cut(), cut(), { providerRef: 'sp_out' }]);
      const withdrawal = await createWithdrawal(
        { userId, amount: 50_000n, idempotencyKey: randomUUID(), provider, networkCode: 'airtel_cd' },
        { db: tx },
      );
      expect(withdrawal.status).toBe('CREATED');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(49_000n);

      // Après l'expiration : refait (troisième coupure), jamais rendu, signalé.
      const later = new Date(withdrawal.expiresAt.getTime() + 1_000);
      expect(await refreshPayment(withdrawal.id, { provider, db: tx, now: later })).toBe('review');
      expect(await tx.payment.findUniqueOrThrow({ where: { id: withdrawal.id } })).toMatchObject({
        status: 'CREATED',
        needsReview: true,
      });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(49_000n);

      // La réponse arrive enfin : le retrait suit son cours normal.
      await refreshPayment(withdrawal.id, { provider, db: tx, now: later });
      expect(await tx.payment.findUniqueOrThrow({ where: { id: withdrawal.id } })).toMatchObject({
        status: 'PENDING',
        providerRef: 'sp_out',
      });
    });
  });

  it('montant décimal du fournisseur : crédité s’il est exact, signalé sinon', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const provider = scripted([{ providerRef: 'sp_a' }, { providerRef: 'sp_b' }]);
      const start = () =>
        createDeposit(
          { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider, networkCode: 'orange_cd' },
          { db: tx },
        );
      const event = (/** @type {string} */ providerRef, /** @type {string} */ amount) => ({
        eventId: `${providerRef}:transaction.success`,
        providerRef,
        status: /** @type {const} */ ('succeeded'),
        amount,
        currency: 'CDF',
        payload: {},
      });
      await start();
      expect((await applyProviderEvent('test', event('sp_a', '10200.00'), { db: tx })).outcome).toBe('applied');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);

      await start();
      expect((await applyProviderEvent('test', event('sp_b', '10200.50'), { db: tx })).outcome).toBe('review');
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);
    });
  });
});

describe('dépôt sur la page de paiement du fournisseur', () => {
  it('aucun opérateur envoyé, pays et délai transmis ; la notification retrouve le paiement par son identifiant', async () => {
    await withPlayer(0n, async (tx, userId) => {
      // Un ancien opérateur mémorisé n'est pas envoyé : le joueur choisit sur la page.
      await tx.playerProfile.update({ where: { userId }, data: { networkCode: 'afrimoney_cd' } });
      const provider = {
        ...scripted([{ providerRef: 'checkout:cs_1', checkoutUrl: 'https://pay.saspay.me/checkout/1' }]),
        hostedCollection: true,
      };
      const payment = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider },
        { db: tx },
      );
      expect(payment).toMatchObject({
        status: 'PENDING',
        providerRef: 'checkout:cs_1',
        checkoutUrl: 'https://pay.saspay.me/checkout/1',
        network: null,
        payCurrency: 'CDF',
        payAmount: 10_200n,
      });
      expect(provider.calls[0]).toMatchObject({ network: null, countryCode: 'CD', expiresAt: payment.expiresAt });

      // La transaction de SasPay a sa propre référence.
      const paid = {
        eventId: 'txn_7:transaction.success',
        providerRef: 'txn_7',
        paymentId: payment.id,
        status: /** @type {const} */ ('succeeded'),
        amount: '10200.00',
        currency: 'CDF',
        payload: {},
      };
      expect(await applyProviderEvent('test', paid, { db: tx })).toEqual({ outcome: 'applied', paymentId: payment.id });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(10_000n);
    });
  });

  it('l’identifiant Îlot seul ne retrouve jamais un paiement qui n’est pas passé par la page', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const provider = scripted([{ providerRef: 'sp_9' }]);
      const payment = await createDeposit(
        { userId, amount: 10_000n, idempotencyKey: randomUUID(), provider, networkCode: 'vodacom_cd' },
        { db: tx },
      );
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const forged = {
        eventId: 'txn_8:transaction.success',
        providerRef: 'txn_8',
        paymentId: payment.id,
        status: /** @type {const} */ ('succeeded'),
        amount: '10200.00',
        currency: 'CDF',
        payload: {},
      };
      expect(await applyProviderEvent('test', forged, { db: tx })).toEqual({ outcome: 'review', paymentId: null });
      expect((await getBalances(tx, userId, 'CDF')).available).toBe(0n);
    });
  });
});
