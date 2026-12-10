import { describe, expect, it } from 'vitest';
import { currencyMilestones, parseUsdAmounts, paymentAmounts, shopItemAmounts } from './derived.js';

const SETTING = {
  smallMilestone: '500',
  bigMilestone: '5000',
  minDeposit: '100',
  maxDeposit: '50000',
  minWithdrawal: '100',
  maxWithdrawal: '50000',
  streakMinDeposit: '100',
};
const CDF = { code: 'CDF', decimals: 0, rate: 2_268_345_242n };
const GHS = { code: 'GHS', decimals: 2, rate: 11_472_701n };
const USD = { code: 'USD', decimals: 2, rate: 1_000_000n };

describe('montants de référence en dollars', () => {
  it('lit le réglage en cents', () => {
    expect(parseUsdAmounts(SETTING)).toMatchObject({ smallMilestone: 500n, bigMilestone: 5000n, minDeposit: 100n });
  });

  it('refuse un réglage incomplet, négatif ou incohérent', () => {
    expect(() => parseUsdAmounts(null)).toThrow();
    expect(() => parseUsdAmounts({ ...SETTING, minDeposit: 100 })).toThrow(/minDeposit/);
    expect(() => parseUsdAmounts({ ...SETTING, minDeposit: '0' })).toThrow(/positive/);
    expect(() => parseUsdAmounts({ ...SETTING, bigMilestone: '500' })).toThrow(/big milestone/);
    expect(() => parseUsdAmounts({ ...SETTING, maxDeposit: '50' })).toThrow(/max below min/);
  });

  it('donne les paliers au taux du jour, arrondis à 3 chiffres', () => {
    const usd = parseUsdAmounts(SETTING);
    expect(currencyMilestones(usd, CDF)).toEqual({ smallMilestone: 11_300n, bigMilestone: 113_000n });
    expect(currencyMilestones(usd, GHS)).toEqual({ smallMilestone: 5_740n, bigMilestone: 57_400n });
    expect(currencyMilestones(usd, USD)).toEqual({ smallMilestone: 500n, bigMilestone: 5_000n });
  });

  it('donne les prix de la boutique, un seuil nul reste nul', () => {
    expect(shopItemAmounts({ unlockAtUsd: 2_500n, priceUsd: 25n }, CDF)).toEqual({ unlockAt: 56_700n, price: 567n });
    expect(shopItemAmounts({ unlockAtUsd: 0n, priceUsd: 25n }, USD)).toEqual({ unlockAt: 0n, price: 25n });
  });

  it('donne les plafonds et le minimum de la série', () => {
    expect(paymentAmounts(parseUsdAmounts(SETTING), CDF)).toEqual({
      deposit: { min: 2_270n, max: 1_130_000n },
      withdrawal: { min: 2_270n, max: 1_130_000n },
      streakMinDeposit: 2_270n,
    });
  });
});
