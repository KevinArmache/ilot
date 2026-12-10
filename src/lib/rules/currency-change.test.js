import { describe, expect, it } from 'vitest';
import { convertDown, convert } from './exchange.js';
import { accountCurrencyChoices, convertedRecord } from './currency-change.js';

const CDF = { code: 'CDF', decimals: 0, rate: 2_850_000_000n };
const USD = { code: 'USD', decimals: 2, rate: 1_000_000n };

describe('convertDown', () => {
  it('arrondit toujours vers le bas', () => {
    // 29 000 FC = 10,175… $ → 10,17 $
    expect(convertDown(29_000n, CDF, USD)).toBe(1_017n);
    expect(convert(29_000n, CDF, USD)).toBe(1_018n);
    // 10,17 $ = 28 984,5 FC → 28 984 FC
    expect(convertDown(1_017n, USD, CDF)).toBe(28_984n);
  });

  it('un aller-retour ne crée jamais d’argent', () => {
    for (const amount of [1n, 14n, 15n, 43n, 1_000n, 14_250n, 99_999n]) {
      expect(convertDown(convertDown(amount, CDF, USD), USD, CDF)).toBeLessThanOrEqual(amount);
    }
  });

  it('même monnaie : montant inchangé', () => {
    expect(convertDown(123n, USD, USD)).toBe(123n);
  });
});

describe('accountCurrencyChoices', () => {
  it('monnaie du pays ou dollar', () => {
    expect(accountCurrencyChoices('CDF')).toEqual(['CDF', 'USD']);
    expect(accountCurrencyChoices('USD')).toEqual(['USD']);
  });
});

describe('convertedRecord', () => {
  const toUsd = { ...USD, smallMilestone: 500n, bigMilestone: 5_000n };
  const toCdf = { ...CDF, smallMilestone: 14_300n, bigMilestone: 143_000n };

  it('convertit le record vers le bas', () => {
    // 100 000 FC = 35,08 $ ; l'île a déjà 7 petits paliers (gagnés quand le seuil était plus bas)
    expect(convertedRecord({ record: 100_000n, smallCount: 7n, bigCount: 0n, from: CDF, to: toUsd })).toBe(3_508n);
  });

  it('n’offre jamais un palier de plus à cause de l’arrondi des seuils', () => {
    // 14 250 FC : sous le seuil de 14 300 FC (0 palier) mais 5,00 $ = 1 palier en dollars.
    expect(convertedRecord({ record: 14_250n, smallCount: 0n, bigCount: 0n, from: CDF, to: toUsd })).toBe(499n);
    // 100 000 FC font 6 paliers de 14 300 FC, mais 35,08 $ en feraient 7 : on s'arrête juste avant.
    expect(convertedRecord({ record: 100_000n, smallCount: 6n, bigCount: 0n, from: CDF, to: toUsd })).toBe(3_499n);
    // Même règle pour les grands paliers.
    expect(convertedRecord({ record: 142_600n, smallCount: 9n, bigCount: 0n, from: CDF, to: toUsd })).toBe(4_999n);
  });

  it('dans l’autre sens aussi', () => {
    // 50,00 $ = 142 500 FC, sous le grand seuil de 143 000 FC : rien à plafonner
    expect(convertedRecord({ record: 5_000n, smallCount: 10n, bigCount: 1n, from: USD, to: toCdf })).toBe(142_500n);
  });
});
