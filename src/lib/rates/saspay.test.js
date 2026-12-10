import { describe, expect, it } from 'vitest';
import { networksFromMyRates, ratesFromSaspay } from './saspay.js';

// Extraits des réponses SasPay du 2026-12-10.
const RATE_ROWS = [
  { from_currency: 'USD', to_currency: 'XOF', rate: '568.08009829', updated_at: '2026-12-10T10:25:41.742972Z' },
  { from_currency: 'CDF', to_currency: 'USD', rate: '0.00044085', updated_at: '2026-12-10T10:25:07.953320Z' },
  { from_currency: 'USD', to_currency: 'ZMW', rate: '19.68000369', updated_at: '2026-12-10T10:25:41.756438Z' },
  // Deux sens pour GHS : le plus récent l'emporte.
  { from_currency: 'GHS', to_currency: 'USD', rate: '0.08716343', updated_at: '2026-12-10T10:25:14.014402Z' },
  { from_currency: 'USD', to_currency: 'GHS', rate: '11.10', updated_at: '2026-11-01T00:00:00Z' },
  { from_currency: 'USD', to_currency: 'UYU', rate: '40.26800431', updated_at: '2026-12-10T10:25:41.740856Z' },
  { from_currency: 'USD', to_currency: 'KES', rate: 'n/a', updated_at: '2026-12-10T10:25:41.740856Z' },
];

/**
 * @param {string} country
 * @param {string} currency
 * @param {string} code
 * @param {{ payin?: boolean, payout?: boolean, otp?: boolean }} [flags]
 */
function network(country, currency, code, { payin = true, payout = true, otp = false } = {}) {
  return {
    country_code: country,
    currency,
    network_code: code,
    network_name: code.toUpperCase(),
    payin: {
      available: payin,
      otp_required: otp,
      otp_instructions: otp ? 'Composez #144*82# pour {amount}' : '',
      tiers: [{ percent: 3, fixed: 0, fee_charge_mode: 'ADD_ON' }],
    },
    payout: { available: payout, otp_required: false, otp_instructions: '', tiers: [] },
  };
}

describe('taux SasPay', () => {
  it('prend USD>X tel quel ou l’inverse de X>USD, le plus récent des deux', () => {
    const { rates, missing } = ratesFromSaspay(RATE_ROWS, ['USD', 'XOF', 'CDF', 'ZMW', 'GHS', 'KES', 'TZS']);
    expect(rates.get('XOF')).toMatchObject({ unitsPerUsd: 568_080_098n, sourceRate: 'USD>XOF 568.08009829' });
    expect(rates.get('CDF')).toMatchObject({ unitsPerUsd: 2_268_345_242n, sourceRate: 'CDF>USD 0.00044085' });
    expect(rates.get('ZMW')?.unitsPerUsd).toBe(19_680_004n);
    expect(rates.get('GHS')).toMatchObject({ unitsPerUsd: 11_472_701n, sourceRate: 'GHS>USD 0.08716343' });
    expect(rates.get('CDF')?.observedAt.toISOString()).toBe('2026-12-10T10:25:07.953Z');
    expect(rates.has('USD')).toBe(false);
    expect(missing).toEqual(['KES', 'TZS']);
  });
});

describe('réseaux SasPay', () => {
  it('garde le mobile money des pays d’Îlot, la RDC en dollars comprise', () => {
    const countries = new Map([
      ['CD', 'CDF'],
      ['CI', 'XOF'],
      ['NG', 'NGN'],
    ]);
    const { networks, skipped } = networksFromMyRates(
      [
        network('CD', 'CDF', 'orange_cd'),
        network('XC', 'USD', 'orange_cd_usd'),
        network('CI', 'XOF', 'orange_ci', { otp: true, payout: false }),
        network('XX', 'USD', 'card'),
        network('XY', 'USD', 'crypto'),
        network('NG', 'NGN', 'allbanks_ng'),
        network('GM', 'GMD', 'wave_gm'),
        network('CI', 'USD', 'mtn_ci_usd'),
        network('CD', 'XAF', 'odd_cd'),
        { network_code: 'Bad Code', country_code: 'CD', currency: 'CDF' },
      ],
      countries,
    );
    expect(networks.map((entry) => entry.code)).toEqual(['orange_cd', 'orange_cd_usd', 'orange_ci', 'mtn_ci_usd']);
    expect(networks[1]).toMatchObject({ countryCode: 'CD', currencyCode: 'USD', providerCountry: 'XC' });
    expect(networks[2]).toMatchObject({
      payinAvailable: true,
      payoutAvailable: false,
      otpRequired: true,
      otpInstructions: 'Composez #144*82# pour {amount}',
    });
    expect(networks[0].payinFees).toEqual([{ percent: 3, fixed: 0, fee_charge_mode: 'ADD_ON' }]);
    expect(skipped).toEqual([
      { code: 'card', country: 'XX', reason: 'unknown_country' },
      { code: 'crypto', country: 'XY', reason: 'unknown_country' },
      { code: 'allbanks_ng', country: 'NG', reason: 'not_mobile_money' },
      { code: 'wave_gm', country: 'GM', reason: 'unknown_country' },
      { code: 'odd_cd', country: 'CD', reason: 'currency' },
      { code: 'Bad Code', country: 'CD', reason: 'invalid' },
    ]);
  });
});
