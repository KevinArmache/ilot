import { describe, expect, it } from 'vitest';
import { withPlayer } from '@/test/players';
import { SaspayError } from '../saspay/client.js';
import { refreshRates, setManualRate } from './refresh.js';

// Relecture des taux et des réseaux SasPay (`pnpm test:db`, taux de test : 2 000 FC et
// 600 FCFA pour 1 $). SasPay est simulé ; chaque test tourne dans une transaction ANNULÉE.

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/**
 * @param {Tx} tx
 * @param {{ rows?: any[], dropNetwork?: string, failWith?: Error }} options
 * @returns {Promise<import('../saspay/client.js').SaspayClient>}
 */
async function fakeSaspay(tx, { rows = [], dropNetwork, failWith }) {
  const known = await tx.paymentNetwork.findMany();
  const myRates = known
    .filter((network) => network.code !== dropNetwork)
    .map((network) => ({
      country_code: network.providerCountry,
      currency: network.currencyCode,
      network_code: network.code,
      network_name: network.name,
      payin: { available: network.payinAvailable, otp_required: network.otpRequired, tiers: network.payinFees },
      payout: { available: network.payoutAvailable, otp_required: false, tiers: network.payoutFees },
    }));
  myRates.push({
    country_code: 'CD',
    currency: 'CDF',
    network_code: 'newnet_cd',
    network_name: 'Nouveau réseau',
    payin: { available: true, otp_required: false, tiers: [] },
    payout: { available: false, otp_required: false, tiers: [] },
  });
  return {
    env: 'live',
    async get() {
      if (failWith) throw failWith;
      return myRates;
    },
    async getAll(_path, query = {}) {
      if (failWith) throw failWith;
      return rows.filter((row) => (query.from_currency ? row.from_currency === 'USD' : row.to_currency === 'USD'));
    },
    async post() {
      throw new Error('no write in rate refresh');
    },
  };
}

/**
 * @param {Tx} tx
 * @param {string} code
 */
async function currencyState(tx, code) {
  const [currency, rate, mango] = await Promise.all([
    tx.currency.findUniqueOrThrow({ where: { code }, select: { smallMilestone: true, bigMilestone: true } }),
    tx.exchangeRate.findFirstOrThrow({
      where: { currencyCode: code },
      orderBy: { id: 'desc' },
      select: { unitsPerUsd: true, source: true },
    }),
    tx.shopItemPrice.findUniqueOrThrow({
      where: { shopItemId_currencyCode: { shopItemId: 'shop-mango', currencyCode: code } },
      select: { unlockAt: true, price: true },
    }),
  ]);
  return { ...currency, ...rate, mango };
}

const AT = '2026-12-10T10:25:00Z';

describe('relecture des taux SasPay', () => {
  it('applique les petits écarts, refuse les grands, met les réseaux à jour', async () => {
    await withPlayer(120_000n, async (tx, userId) => {
      const client = await fakeSaspay(tx, {
        rows: [
          { from_currency: 'CDF', to_currency: 'USD', rate: '0.00047619', updated_at: AT }, // 2 100 FC
          { from_currency: 'USD', to_currency: 'XOF', rate: '700', updated_at: AT }, // +16,7 %
          { from_currency: 'USD', to_currency: 'XAF', rate: '600', updated_at: AT }, // inchangé
        ],
        dropNetwork: 'vodacom_cd',
      });
      const report = await refreshRates({ client, db: tx });

      expect(report).toMatchObject({ ok: false, rejected: [{ code: 'XOF', changeBps: 1667 }] });
      expect('updated' in report && report.updated.map((entry) => entry.code)).toEqual(['CDF']);
      expect('missing' in report && report.missing).toContain('KES');
      expect(await currencyState(tx, 'CDF')).toEqual({
        smallMilestone: 10_500n,
        bigMilestone: 105_000n,
        unitsPerUsd: 2_100_002_100n,
        source: 'saspay',
        mango: { unlockAt: 52_500n, price: 525n },
      });
      // XOF refusé : rien ne change.
      expect(await currencyState(tx, 'XOF')).toMatchObject({ smallMilestone: 3_000n, unitsPerUsd: 600_000_000n });
      // L'île garde ses 12 petits paliers malgré le seuil plus haut.
      expect(await tx.island.findUniqueOrThrow({ where: { userId }, select: { smallCount: true } })).toEqual({
        smallCount: 12,
      });

      expect(await tx.paymentNetwork.findUniqueOrThrow({ where: { code: 'vodacom_cd' } })).toMatchObject({
        payinAvailable: false,
        payoutAvailable: false,
      });
      expect(await tx.paymentNetwork.findUniqueOrThrow({ where: { code: 'newnet_cd' } })).toMatchObject({
        countryCode: 'CD',
        payinAvailable: true,
      });
      const audit = await tx.auditLog.findFirstOrThrow({
        where: { action: { startsWith: 'rates.' } },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).toMatchObject({ action: 'rates.alert', targetType: 'exchangeRate' });
      expect(audit.data).toMatchObject({ withdrawn: ['vodacom_cd'], rejected: [{ code: 'XOF' }] });
    });
  });

  it('SasPay injoignable : alerte, rien ne change', async () => {
    await withPlayer(0n, async (tx) => {
      const before = await currencyState(tx, 'CDF');
      const client = await fakeSaspay(tx, {
        failWith: new SaspayError('SasPay unreachable', { code: 'network', ambiguous: true }),
      });
      await expect(refreshRates({ client, db: tx })).resolves.toEqual({
        ok: false,
        fetchFailed: { status: 0, code: 'network' },
      });
      expect(await currencyState(tx, 'CDF')).toEqual(before);
      expect(
        await tx.auditLog.findFirstOrThrow({ where: { action: 'rates.alert' }, orderBy: { createdAt: 'desc' } }),
      ).toMatchObject({ data: { ok: false, fetchFailed: { code: 'network' } } });
    });
  });

  it('un taux saisi à la main passe même au-delà de 15 %', async () => {
    await withPlayer(0n, async (tx, userId) => {
      const applied = await setManualRate({ code: 'XOF', unitsPerUsd: 700_000_000n, actorId: userId, db: tx });
      expect(applied.updated.map((entry) => entry.code)).toEqual(['XOF']);
      expect(await currencyState(tx, 'XOF')).toEqual({
        smallMilestone: 3_500n,
        bigMilestone: 35_000n,
        unitsPerUsd: 700_000_000n,
        source: 'manual',
        mango: { unlockAt: 17_500n, price: 175n },
      });
      expect(
        await tx.auditLog.findFirstOrThrow({ where: { action: 'rates.manual' }, orderBy: { createdAt: 'desc' } }),
      ).toMatchObject({ actorId: userId, targetId: 'XOF' });
    });
  });
});
