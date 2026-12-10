import { describe, expect, it } from 'vitest';
import {
  convert,
  fromUsd,
  fromUsdExact,
  parseRate,
  rateChangeBps,
  roundSignificant,
  toUsd,
  USD_RATE,
} from './exchange.js';

const CDF = { code: 'CDF', decimals: 0 };
const XOF = { code: 'XOF', decimals: 0 };
const GHS = { code: 'GHS', decimals: 2 };
const USD = { code: 'USD', decimals: 2 };
const CDF_RATE = 2_850_000_000n; // 2 850 FC pour 1 $
const XOF_RATE = 567_500_000n; // 567,5 FCFA pour 1 $
const GHS_RATE = 15_250_000n; // 15,25 cedis pour 1 $

describe('parseRate', () => {
  it.each([
    ['2850', 2_850_000_000n],
    ['2850.5', 2_850_500_000n],
    ['567.123456', 567_123_456n],
    ['567.1234565', 567_123_457n],
    ['15.25', 15_250_000n],
  ])('%s → %s millionièmes', (text, expected) => {
    expect(parseRate(text)).toBe(expected);
  });

  it('prend l’inverse quand le texte donne des dollars pour une unité', () => {
    expect(parseRate('0.0004', { invert: true })).toBe(2_500_000_000n);
    expect(parseRate('1', { invert: true })).toBe(USD_RATE);
  });

  it.each(['', 'abc', '-1', '0', '0.000', '1,5', '1e3'])('refuse « %s »', (text) => {
    expect(() => parseRate(text)).toThrow();
  });
});

describe('roundSignificant (3 chiffres significatifs, moitié vers le haut)', () => {
  it.each([
    [14_250n, 14_300n],
    [14_249n, 14_200n],
    [2_837n, 2_840n],
    [2_850n, 2_850n],
    [142_500n, 143_000n],
    [999n, 999n],
    [9_995n, 10_000n],
    [7n, 7n],
    [0n, 0n],
  ])('%s → %s', (amount, expected) => {
    expect(roundSignificant(amount)).toBe(expected);
  });
});

describe('fromUsd : même valeur dans chaque monnaie', () => {
  it.each([
    [100n, CDF, CDF_RATE, 2_850n, '1 $ → 2 850 FC'],
    [500n, CDF, CDF_RATE, 14_300n, '5 $ → 14 250 FC, arrondi à 14 300 FC'],
    [5_000n, CDF, CDF_RATE, 143_000n, '50 $ → 142 500 FC, arrondi à 143 000 FC'],
    [500n, XOF, XOF_RATE, 2_840n, '5 $ → 2 837,5 FCFA, arrondi à 2 840 FCFA'],
    [500n, GHS, GHS_RATE, 7_630n, '5 $ → 76,25 cedis, arrondi à 76,30 cedis'],
    [500n, USD, USD_RATE, 500n, 'le dollar reste exact'],
    [123n, USD, USD_RATE, 123n, 'même un montant non rond en dollars'],
  ])('%s cents → %s (%s)', (cents, currency, rate, expected) => {
    expect(fromUsd(cents, currency, rate)).toBe(expected);
  });

  it('n’écarte jamais de plus de 0,5 % de la valeur exacte', () => {
    for (const cents of [100n, 250n, 500n, 1_000n, 5_000n, 50_000n]) {
      const exact = fromUsdExact(cents, CDF, CDF_RATE);
      const rounded = fromUsd(cents, CDF, CDF_RATE);
      const gap = rounded > exact ? rounded - exact : exact - rounded;
      expect(gap * 200n).toBeLessThanOrEqual(exact);
    }
  });

  it('refuse un montant nul ou un taux invalide', () => {
    expect(() => fromUsd(0n, CDF, CDF_RATE)).toThrow();
    expect(() => fromUsd(100n, CDF, 0n)).toThrow();
    expect(() => fromUsd(100n, CDF, /** @type {any} */ (2850))).toThrow();
  });
});

describe('convert et toUsd (paiements d’un compte en dollars)', () => {
  it('10,20 $ coûtent 29 070 FC, et 29 070 FC valent 10,20 $', () => {
    const usd = { ...USD, rate: USD_RATE };
    const cdf = { ...CDF, rate: CDF_RATE };
    expect(convert(1_020n, usd, cdf)).toBe(29_070n);
    expect(convert(29_070n, cdf, usd)).toBe(1_020n);
    expect(toUsd(29_070n, CDF, CDF_RATE)).toBe(1_020n);
  });

  it('passe d’une monnaie locale à une autre par le dollar', () => {
    // 2 850 FC = 1 $ = 567,5 FCFA → 568 FCFA (arrondi au plus proche)
    expect(convert(2_850n, { ...CDF, rate: CDF_RATE }, { ...XOF, rate: XOF_RATE })).toBe(568n);
  });

  it('garde un montant identique dans la même monnaie, et ne rend jamais 0 pour un montant positif', () => {
    expect(convert(1_234n, { ...CDF, rate: CDF_RATE }, { ...CDF, rate: CDF_RATE })).toBe(1_234n);
    expect(convert(1n, { ...CDF, rate: CDF_RATE }, { ...USD, rate: USD_RATE })).toBe(1n);
    expect(convert(0n, { ...CDF, rate: CDF_RATE }, { ...USD, rate: USD_RATE })).toBe(0n);
  });
});

describe('rateChangeBps', () => {
  it('mesure l’écart entre deux taux, dans les deux sens', () => {
    expect(rateChangeBps(2_850_000_000n, 2_850_000_000n)).toBe(0n);
    expect(rateChangeBps(2_000_000_000n, 2_300_000_000n)).toBe(1_500n);
    expect(rateChangeBps(2_000_000_000n, 1_700_000_000n)).toBe(1_500n);
  });
});
