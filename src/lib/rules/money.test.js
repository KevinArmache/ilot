import { describe, expect, it } from 'vitest';
import { mulDivHalfUp, percentOf, toRateBps } from './money.js';

describe('percentOf (arrondi au plus proche, moitié vers le haut)', () => {
  it.each([
    // [montant, taux en points de base, attendu, cas]
    [100_000n, 200, 2_000n, '2 % de 100 000 FC'],
    [50_000n, 200, 1_000n, '2 % de 50 000 FC'],
    [100_000n, 500, 5_000n, '5 % de 100 000 FC'],
    [1_234n, 200, 25n, '2 % de 1 234 FC = 24,68 → 25'],
    [25n, 200, 1n, '2 % de 25 FC = 0,5 → 1 (moitié vers le haut)'],
    [24n, 200, 0n, '2 % de 24 FC = 0,48 → 0'],
    [1_025n, 200, 21n, '2 % de 10,25 $ (en centimes) = 20,5 → 21'],
    [9n, 500, 0n, '5 % de 9 = 0,45 → 0'],
    [10n, 500, 1n, '5 % de 10 = 0,5 → 1'],
    [0n, 200, 0n, 'montant nul'],
    [777n, 0, 0n, 'taux nul'],
    [777n, 10_000, 777n, 'taux de 100 %'],
  ])('%s × %s pb = %s (%s)', (amount, rate, expected) => {
    expect(percentOf(amount, rate)).toBe(expected);
  });

  it('reste exact sur de très grands montants', () => {
    expect(percentOf(10n ** 20n, 200)).toBe(2n * 10n ** 18n);
  });
});

describe('mulDivHalfUp', () => {
  it('arrondit une division quelconque', () => {
    expect(mulDivHalfUp(10n, 1n, 3n)).toBe(3n); // 3,33
    expect(mulDivHalfUp(20n, 1n, 3n)).toBe(7n); // 6,67
    expect(mulDivHalfUp(3n, 1n, 2n)).toBe(2n); // 1,5
  });

  it('refuse tout ce qui n’est pas un BigInt positif', () => {
    expect(() => mulDivHalfUp(/** @type {any} */ (100), 1n, 2n)).toThrow(TypeError);
    expect(() => mulDivHalfUp(-1n, 1n, 2n)).toThrow(RangeError);
    expect(() => mulDivHalfUp(1n, 1n, 0n)).toThrow(RangeError);
  });
});

describe('toRateBps', () => {
  it('accepte un entier de 0 à 10 000', () => {
    expect(toRateBps(200)).toBe(200n);
    expect(toRateBps(10_000n)).toBe(10_000n);
  });

  it.each([1.5, -1, 10_001, Number.NaN, '200'])('refuse %s', (rate) => {
    expect(() => toRateBps(/** @type {any} */ (rate))).toThrow();
  });
});
